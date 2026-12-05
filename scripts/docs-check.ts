import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { NOTE_POSITIONS, OPERATION_ROLES } from '../src/author.ts';
import { DIAGNOSTIC_CODES } from '../src/model.ts';
import { DEFAULT_METRICS } from '../src/metrics.ts';

const ROOT = resolve(import.meta.dir, '..');
const WORK = join(ROOT, '.tmp', 'docs-check');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
  files: string[];
  version: string;
  dependencies?: Record<string, string>;
};

type Status = 'pass' | 'fail' | 'skip';
interface Finding {
  readonly doc: string;
  readonly check: string;
  readonly status: Status;
  readonly detail: string;
}

const findings: Finding[] = [];
const add = (doc: string, check: string, status: Status, detail: string): void => {
  findings.push({ doc, check, status, detail });
};

const tracked = Bun.spawnSync({ cmd: ['git', 'ls-files', '*.md'], cwd: ROOT }).stdout.toString()
  .trim().split('\n').filter(Boolean);
const untracked = Bun.spawnSync({ cmd: ['git', 'ls-files', '--others', '--exclude-standard', '*.md'], cwd: ROOT }).stdout.toString()
  .trim().split('\n').filter(Boolean);
const docs = [...new Set([...tracked, ...untracked])].filter((path) => !path.startsWith('.agents/'));
if (docs.length === 0) add('docs', 'document set', 'fail', 'git ls-files returned no Markdown documents');
const historical = (path: string): boolean => path.startsWith('docs/adr/');
const source = (path: string): string => readFileSync(join(ROOT, path), 'utf8');

function section(text: string, heading: RegExp): string {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => heading.test(line));
  if (start < 0) return '';
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^#{1,6} /.test(lines[index] ?? '')) {
      end = index;
      break;
    }
  }
  return lines.slice(start + 1, end).join('\n');
}

function tableRows(markdown: string): string[][] {
  return markdown.split('\n')
    .filter((line) => /^\|/.test(line) && !/^\|\s*-/.test(line))
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
}

function codeSpans(text: string): string[] {
  return [...text.matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? '');
}

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

function checkCommands(): void {
  for (const doc of docs) {
    for (const match of source(doc).matchAll(/bun run ([a-zA-Z0-9:_-]+)/g)) {
      const name = match[1] ?? '';
      if (pkg.scripts[name] === undefined) add(doc, 'command', 'fail', `bun run ${name} is not a package script`);
    }
  }
}

function headingSlugs(text: string): string[] {
  return text.split('\n')
    .filter((line) => /^#{1,6} /.test(line))
    .map((line) => line.replace(/^#{1,6}\s+/, '').toLowerCase()
      .replace(/[`*_~[\]]/g, '')
      .replace(/[^\w\s-]/g, '')
      .replace(/\s+/g, '-'));
}

function anchorExists(text: string, fragment: string): boolean {
  return headingSlugs(text).includes(decodeURIComponent(fragment).toLowerCase());
}

function checkLinks(): void {
  for (const doc of docs) {
    const text = source(doc);
    for (const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const link = match[1] ?? '';
      if (/^(https?:|mailto:)/.test(link)) continue;
      const [target, fragment = ''] = link.split('#');
      if ((target ?? '') === '') {
        if (fragment !== '' && !anchorExists(text, fragment)) add(doc, 'link', 'fail', `#${fragment} names no heading in ${doc}`);
        continue;
      }
      const path = resolve(ROOT, dirname(doc), target ?? '');
      if (!existsSync(path)) {
        add(doc, 'link', 'fail', `${target} does not resolve from ${dirname(doc)}`);
        continue;
      }
      if (fragment !== '' && statSync(path).isFile() && !anchorExists(readFileSync(path, 'utf8'), fragment)) {
        add(doc, 'link', 'fail', `#${fragment} names no heading in ${target}`);
      }
    }
  }
}

function checkPaths(): void {
  const knownExtension = /\.(md|ts|tsx|mjs|js|json|toml|lock|html|css|png|webp|sh|py|yml|yaml|txt)$/;
  for (const doc of docs) {
    if (historical(doc)) continue;
    for (const span of codeSpans(source(doc))) {
      const value = span.replace(/[.,;:]+$/, '');
      if (value === '' || /\s/.test(value) || /[<>*|[\]]/.test(value)) continue;
      if (/^(https?:|mailto:|~)/.test(value)) continue;
      if (/^\/?[a-z-]+\/\d+$/.test(value) || /^\/\d+$/.test(value)) continue;
      if (!value.includes('/') && (!knownExtension.test(value) || doc === 'README.md')) continue;
      if (/^(bun|bunx|node|npm|npx|git|cat|llm-arch-diagram)\b/.test(value)) continue;
      const bases = [ROOT, join(ROOT, dirname(doc)), join(ROOT, 'skills', 'draw-llm-architecture')];
      if (bases.some((base) => existsSync(join(base, value)))) continue;
      if (value === '../llm-arch-reproduction') continue;
      if (/^(images\/|reproduction\/|\.tmp\/|examples\/out\/|\.atlas\/|\.pstack\/|dist\/)/.test(value)) continue;
      if (/^(node_modules|united-astryx|components\/50-layer|core|ir|30-ir|20-build)\//.test(value)) continue;
      add(doc, 'path', 'fail', `${value} does not exist from ${dirname(doc)}`);
    }
  }
}

function checkSpec(): void {
  for (const doc of docs) {
    for (const match of source(doc).matchAll(/llm-arch-diagram\/(\d+)/g)) {
      if (match[1] !== '2') add(doc, 'spec', 'fail', `llm-arch-diagram/${match[1]}`);
    }
  }
}

function checkReadmeConstants(): void {
  const readme = source('README.md');
  const roles = tableRows(section(readme, /^### Roles and natural size/))
    .map((row) => codeSpans(row[0] ?? '')[0])
    .filter((role): role is string => role !== undefined);
  if (JSON.stringify(roles) !== JSON.stringify([...OPERATION_ROLES])) {
    add('README.md', 'roles', 'fail', `table ${roles.join(',')} != source ${OPERATION_ROLES.join(',')}`);
  }
  const notePositions = new Set(tableRows(section(readme, /^### Notes/)).flatMap((row) => codeSpans(row[0] ?? '')));
  if (JSON.stringify([...notePositions].sort()) !== JSON.stringify([...NOTE_POSITIONS].sort())) {
    add('README.md', 'note positions', 'fail', `table ${[...notePositions].join(',')} != source ${NOTE_POSITIONS.join(',')}`);
  }
  const diagnostics = tableRows(section(readme, /^## Validation/))
    .map((row) => codeSpans(row[0] ?? '')[0])
    .filter((code): code is string => code !== undefined);
  if (JSON.stringify([...diagnostics].sort()) !== JSON.stringify([...DIAGNOSTIC_CODES].sort())) {
    add('README.md', 'diagnostics', 'fail', `table has ${diagnostics.length}, source has ${DIAGNOSTIC_CODES.length}`);
  }
  const widths = [...readme.matchAll(/(\d+)px wide/g)].map((match) => Number(match[1]));
  if (widths.length === 0 || widths.some((width) => width !== DEFAULT_METRICS.canvas.width)) {
    add('README.md', 'canvas width', 'fail', `${widths.join(',') || 'none'} != ${DEFAULT_METRICS.canvas.width}`);
  }
  const heights = [...readme.matchAll(/(\d+)px minimum/g)].map((match) => Number(match[1]));
  if (heights.length === 0 || heights.some((height) => height !== DEFAULT_METRICS.canvas.top * 2)) {
    add('README.md', 'canvas minimum', 'fail', `${heights.join(',') || 'none'} != ${DEFAULT_METRICS.canvas.top * 2}`);
  }
  const paletteFields = (source('src/model.ts').match(/export interface Palette \{([\s\S]*?)\n\}/)?.[1] ?? '')
    .split('\n').filter((line) => /readonly \w+: string;/.test(line)).length;
  if (!/three colours/.test(readme) || paletteFields !== 3) add('README.md', 'palette', 'fail', `prose says three, source has ${paletteFields}`);
  if (!readme.includes(`\`${pkg.version}\``)) add('README.md', 'version', 'fail', `README does not name ${pkg.version}`);
  if (Object.keys(pkg.dependencies ?? {}).length !== 0 || !/no runtime dependency/.test(readme)) {
    add('README.md', 'runtime dependency', 'fail', 'package.json dependencies and the README disagree');
  }
  for (const entry of ['dist', 'components', 'docs', 'examples/tiny-model.mjs', 'skills']) {
    if (!pkg.files.includes(entry)) add('package.json', 'files', 'fail', `${entry} is not packed`);
  }
}

function checkGates(): void {
  const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const gates = (pkg.scripts.check ?? '').split('&&')
    .map((part) => part.trim().replace(/^bun run /, '').replace(/^bun /, ''));
  const agentWord = /one gate of (\w+)/.exec(source('AGENTS.md'))?.[1];
  if (agentWord === undefined || words[agentWord] !== gates.length) {
    add('AGENTS.md', 'gate count', 'fail', `says ${agentWord ?? 'nothing'}, package.json runs ${gates.length}`);
  }
  const lines = source('README.md').split('\n');
  const start = lines.findIndex((line) => line.startsWith('`check` runs'));
  const paragraph = start < 0 ? '' : (lines.slice(start).join('\n').split(/\n\s*\n/)[0] ?? '').replace(/\s+/g, ' ');
  const readmeWord = /(\w+) gates/.exec(paragraph)?.[1];
  if (readmeWord === undefined || words[readmeWord] !== gates.length) {
    add('README.md', 'gate count', 'fail', `says ${readmeWord ?? 'nothing'}, package.json runs ${gates.length}`);
  }
  const aliases: Record<string, RegExp> = {
    typecheck: /typecheck/,
    'docs:check': /documentation|docs? check/,
    'text-width:check': /font table|text-width/,
    'brace:check': /brace/,
    'python:check': /python/i,
    'corpus:untracked': /corpus/,
    test: /tests?/,
    examples: /examples?/,
    'golden:check': /golden/,
  };
  for (const gate of gates) {
    const alias = aliases[gate];
    if (alias === undefined) add('package.json', 'gate alias', 'fail', `${gate} has no documented name`);
    else if (!alias.test(paragraph)) add('README.md', 'check paragraph', 'fail', `does not mention ${gate}`);
  }
}

function checkEvidence(): void {
  const dir = join(ROOT, 'docs', 'evidence');
  if (!existsSync(dir)) return;
  for (const path of walk(dir)) {
    const name = path.slice(dir.length + 1);
    if (!/-before-after\.png$/.test(name)) add('docs/evidence', 'evidence naming', 'fail', `${name} is not <slug>-before-after.png`);
    const size = statSync(path).size;
    if (size > 100 * 1024) add('docs/evidence', 'evidence size', 'fail', `${name} is ${size} bytes`);
  }
}

function checkAdrGraph(): void {
  const dir = join(ROOT, 'docs', 'adr');
  const adrs = readdirSync(dir)
    .filter((name) => /^\d{4}-.*\.md$/.test(name))
    .map((name) => {
      const text = source(join('docs', 'adr', name));
      return { number: name.slice(0, 4), path: join('docs', 'adr', name), header: text.split(/\n## /)[0] ?? '' };
    });
  const byNumber = new Map(adrs.map((adr) => [adr.number, adr]));
  const index = new Map<string, string>();
  for (const row of tableRows(source('docs/adr/README.md'))) {
    if (!/^\d{4}$/.test(row[0] ?? '')) continue;
    const number = row[0] ?? '';
    if (index.has(number)) add('docs/adr/README.md', 'adr index', 'fail', `duplicate row for ${number}`);
    index.set(number, row[row.length - 1] ?? '');
  }
  for (const number of index.keys()) {
    if (!byNumber.has(number)) add('docs/adr/README.md', 'adr index', 'fail', `row ${number} has no ADR file`);
  }
  for (const adr of adrs) {
    const status = index.get(adr.number);
    if (status === undefined) {
      add('docs/adr/README.md', 'adr index', 'fail', `no row for ${adr.number}`);
      continue;
    }
    const supersededByAdr = /superseded by ADR (\d{4})/i.exec(adr.header)?.[1];
    const superseded = /superseded by/i.test(adr.header);
    const supersedes = /supersedes ADR (\d{4})/i.exec(adr.header)?.[1];
    if (supersededByAdr !== undefined && !status.toLowerCase().includes(`superseded by ${supersededByAdr}`)) {
      add('docs/adr/README.md', 'adr index', 'fail', `${adr.number} header says superseded by ${supersededByAdr}, index says "${status}"`);
    }
    if (superseded && supersededByAdr === undefined && !/superseded/i.test(status)) {
      add('docs/adr/README.md', 'adr index', 'fail', `${adr.number} header says superseded, index says "${status}"`);
    }
    if (!superseded && /accepted/i.test(adr.header) && !/accepted/i.test(status)) {
      add('docs/adr/README.md', 'adr index', 'fail', `${adr.number} header says accepted, index says "${status}"`);
    }
    if (supersedes !== undefined) {
      const target = byNumber.get(supersedes);
      if (target === undefined) add(adr.path, 'adr graph', 'fail', `supersedes ADR ${supersedes}, which does not exist`);
      else if (!new RegExp(`superseded by ADR ${adr.number}`, 'i').test(target.header)) {
        add(adr.path, 'adr graph', 'fail', `supersedes ${supersedes}, but ${supersedes} does not name ${adr.number}`);
      }
    }
  }
}

function checkCli(): void {
  const readme = source('README.md');
  const jsonBlock = /```json\n([\s\S]*?)```/.exec(readme)?.[1];
  if (jsonBlock === undefined) {
    add('README.md', 'json block', 'fail', 'no json block');
    return;
  }
  JSON.parse(jsonBlock);
  rmSync(WORK, { recursive: true, force: true });
  const dir = join(WORK, 'cli');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'tiny-model.json'), jsonBlock);
  const cli = join(ROOT, 'cli', 'render.ts');
  const run = (args: string[], stdin?: string) => Bun.spawnSync({
    cmd: [process.execPath, cli, ...args],
    cwd: dir,
    stdin: stdin === undefined ? undefined : new TextEncoder().encode(stdin),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const fileRun = run(['tiny-model.json', 'tiny-model.html']);
  if (fileRun.exitCode !== 0 || !existsSync(join(dir, 'tiny-model.html'))) {
    add('README.md', 'cli block', 'fail', `file form exited ${fileRun.exitCode}`);
  }
  const stdinRun = run(['-', '-'], jsonBlock);
  if (stdinRun.exitCode !== 0 || stdinRun.stdout.toString().length === 0) {
    add('README.md', 'cli block', 'fail', `stdin form exited ${stdinRun.exitCode}`);
  }
  const helpRun = run(['--help']);
  if (helpRun.exitCode !== 0 || !helpRun.stdout.toString().includes('Usage:')) {
    add('README.md', 'cli block', 'fail', `--help exited ${helpRun.exitCode}`);
  }
  const usageRun = run(['--bogus']);
  if (usageRun.exitCode !== 2) add('README.md', 'cli usage', 'fail', `usage error exited ${usageRun.exitCode}, not 2`);
  const badRun = run(['-', '-'], '{"spec":"nope"}');
  if (badRun.exitCode !== 1 || !/llm-arch-diagram: .+ at .+: /.test(badRun.stderr.toString())) {
    add('README.md', 'cli rejection', 'fail', `rejection exited ${badRun.exitCode}: ${badRun.stderr.toString().trim()}`);
  }
}

function main(): void {
  checkCommands();
  checkLinks();
  checkPaths();
  checkSpec();
  checkReadmeConstants();
  checkGates();
  checkEvidence();
  checkAdrGraph();
  checkCli();

  const width = Math.max(...findings.map((finding) => finding.check.length), 12);
  for (const finding of findings) {
    console.log(`${finding.status.toUpperCase().padEnd(5)} ${finding.doc}  ${finding.check.padEnd(width)}  ${finding.detail}`);
  }
  const counts = { pass: 0, fail: 0, skip: 0 };
  for (const finding of findings) counts[finding.status] += 1;
  if (findings.length === 0) console.log('docs:check: ok');
  else console.log(`\n${counts.fail} fail, ${counts.skip} skip, ${findings.length} findings`);
  process.exitCode = counts.fail === 0 ? 0 : 1;
}

main();
