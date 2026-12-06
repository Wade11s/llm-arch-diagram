import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EXAMPLES } from '../examples/build.ts';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const EXAMPLES_OUT = join(ROOT, 'examples', 'out');
const CONSUMER = join(ROOT, '.tmp', 'consumer');

interface PackageJson {
  readonly name: string;
  readonly version: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
}

const CONSTRUCTORS = [
  'diagram',
  'operation',
  'residual',
  'stack',
  'detail',
  'note',
  'swiglu',
  'moe',
] as const;

function run(command: string, args: readonly string[], cwd: string): string {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(' ')} exited ${String(result.status ?? result.signal)}\n${result.stdout}${result.stderr}`,
    );
  }
  return result.stdout;
}

function expectIncludes(text: string, needle: string, what: string): void {
  if (!text.includes(needle)) {
    throw new Error(`${what}: missing ${JSON.stringify(needle)}`);
  }
}

function expectExcludes(text: string, needle: string, what: string): void {
  if (text.includes(needle)) {
    throw new Error(`${what}: still contains ${JSON.stringify(needle)}`);
  }
}

function compareBytes(actual: string, expected: string, what: string): void {
  if (actual !== expected) throw new Error(`${what}: bytes differ from ${expected}`);
}

function main(): void {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as PackageJson;
  const tarballName = `${pkg.name.replace(/^@[^/]+\//, '')}-${pkg.version}.tgz`;
  for (const table of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const) {
    if (Object.keys(pkg[table] ?? {}).some((name) => name.startsWith('@astryxdesign/'))) {
      throw new Error(`package.json ${table} still depends on @astryxdesign; the skill is first-party now`);
    }
  }

  rmSync(CONSUMER, { recursive: true, force: true });
  mkdirSync(CONSUMER, { recursive: true });

  run('bun', ['pm', 'pack', '--destination', CONSUMER], ROOT);
  const tarball = join(CONSUMER, tarballName);
  if (!existsSync(tarball)) throw new Error(`bun pm pack wrote no ${tarballName}`);
  console.log(`packed ${basename(tarball)}`);

  writeFileSync(
    join(CONSUMER, 'package.json'),
    `${JSON.stringify({ name: 'llm-arch-diagram-consumer', private: true, type: 'module' }, null, 2)}\n`,
  );
  run('bun', ['add', `./${tarballName}`], CONSUMER);

  const installed = join(CONSUMER, 'node_modules', 'llm-arch-diagram');
  for (const forbidden of ['node_modules/@astryxdesign', 'astryx.integration.mjs']) {
    if (existsSync(join(CONSUMER, forbidden)) || existsSync(join(installed, forbidden))) {
      throw new Error(`the consumer pulled ${forbidden}; the package must stand alone`);
    }
  }

  const docsDir = join(CONSUMER, 'docs');
  mkdirSync(docsDir, { recursive: true });
  for (const example of EXAMPLES) {
    writeFileSync(join(docsDir, `${example.slug}.json`), `${JSON.stringify(example.doc, null, 2)}\n`);
  }
  const slugs = EXAMPLES.map((example) => example.slug);

  copyFileSync(join(ROOT, 'scripts', 'consumer-render.mjs'), join(CONSUMER, 'render.mjs'));
  process.stdout.write(run('node', ['render.mjs', EXAMPLES_OUT, ...slugs], CONSUMER));

  const cli = join(CONSUMER, 'node_modules', '.bin', 'llm-arch-diagram');
  for (const slug of slugs) {
    run(cli, [join('docs', `${slug}.json`), join('out', `${slug}.cli.html`)], CONSUMER);
    compareBytes(
      readFileSync(join(CONSUMER, 'out', `${slug}.cli.html`), 'utf8'),
      readFileSync(join(EXAMPLES_OUT, `${slug}.html`), 'utf8'),
      `cli ${slug}`,
    );
    console.log(`cli ${slug}: matches examples/out`);
  }

  const help = run(cli, ['--help'], CONSUMER);
  expectIncludes(help, 'Usage: llm-arch-diagram', 'packed CLI help');
  const unknown = spawnSync(cli, ['--unknown-option'], { cwd: CONSUMER, encoding: 'utf8' });
  if (unknown.status !== 2 || !unknown.stderr.includes('Usage: llm-arch-diagram')) {
    throw new Error(`packed CLI unknown option exited ${String(unknown.status)}`);
  }
  const invalidJson = spawnSync(cli, ['-', '-'], {
    cwd: CONSUMER,
    encoding: 'utf8',
    input: '{bad json',
  });
  if (invalidJson.status !== 1 || !invalidJson.stderr.includes('cannot read JSON')) {
    throw new Error('packed CLI did not reject invalid JSON');
  }
  console.log('cli help and error probes: ok');

  for (const slug of slugs) {
    run(cli, ['verify', join(EXAMPLES_OUT, `${slug}.html`)], CONSUMER);
    console.log(`cli verify ${slug}: 0 findings`);
  }
  const tamperedFile = join(CONSUMER, 'verify-tampered.html');
  const wire = /(<path[^>]*data-from="final-norm" data-to="output-linear" d="M [\d.]+ [\d.]+ L [\d.]+ )([\d.]+)(")/;
  writeFileSync(
    tamperedFile,
    readFileSync(join(EXAMPLES_OUT, 'llama-3-8b.html'), 'utf8')
      .replace(wire, (_match, head: string, _y: string, tail: string) => `${head}350${tail}`),
  );
  const tampered = spawnSync(cli, ['verify', tamperedFile], { cwd: CONSUMER, encoding: 'utf8' });
  if (tampered.status !== 1 || !tampered.stderr.includes('llm-arch-diagram: connection.endpoint at ')) {
    throw new Error(`packed CLI did not report the truncated wire: ${String(tampered.status)}\n${tampered.stdout}${tampered.stderr}`);
  }
  console.log('cli verify tampered: connection.endpoint');

  const skillDir = join(installed, 'skills', 'draw-llm-architecture');
  const skillFile = join(skillDir, 'SKILL.md');
  if (!existsSync(skillFile)) throw new Error(`the packed package has no ${skillFile}`);
  const skill = readFileSync(skillFile, 'utf8');
  expectIncludes(skill, 'name: draw-llm-architecture', 'packed skill');
  if (!/^description: ".+"$/m.test(skill)) {
    throw new Error('packed skill: no quoted description in the frontmatter');
  }
  expectIncludes(skill, 'llm-arch-diagram/2', 'packed skill');
  for (const linkFile of [
    skillFile,
    join(skillDir, 'references', 'constructors.md'),
    join(skillDir, 'references', 'rich-text.md'),
    join(skillDir, 'references', 'style.md'),
  ]) {
    const text = readFileSync(linkFile, 'utf8');
    for (const match of text.matchAll(/\]\(([^)#]+)(#[^)]*)?\)/g)) {
      const target = match[1] ?? '';
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('/')) continue;
      const resolved = join(dirname(linkFile), target);
      if (!existsSync(resolved)) {
        throw new Error(`packed skill: ${basename(linkFile)} links to missing ${JSON.stringify(target)}`);
      }
    }
  }
  for (const match of skill.matchAll(/`(node_modules\/[^`\s]+)`/g)) {
    if (!existsSync(join(CONSUMER, match[1] ?? ''))) {
      throw new Error(`packed skill: names missing path ${JSON.stringify(match[1])}`);
    }
  }
  expectExcludes(skill, 'llm-arch-diagram/1', 'packed skill');
  expectExcludes(skill, 'astryx', 'packed skill');
  expectExcludes(skill, 'overrides', 'packed skill');
  expectExcludes(skill, 'place:', 'packed skill');
  console.log(`packed skill ${skillFile}: ${Buffer.byteLength(skill)} bytes`);

  const constructorsFile = join(skillDir, 'references', 'constructors.md');
  if (!existsSync(constructorsFile)) throw new Error(`the packed skill has no ${constructorsFile}`);
  const constructors = readFileSync(constructorsFile, 'utf8');
  for (const name of CONSTRUCTORS) {
    expectIncludes(constructors, `## ${name}`, 'packed constructor reference');
  }
  expectIncludes(constructors, '**(required)**', 'packed constructor reference');
  expectIncludes(constructors, '`palette`: `{title: string, accent: string, repeat: string}`', 'packed constructor reference');
  expectIncludes(constructors, '`side`: `{id: string, label: RichText}`', 'packed constructor reference');
  expectIncludes(constructors, '`position`:', 'packed constructor reference');
  expectExcludes(constructors, 'overrides', 'packed constructor reference');
  expectExcludes(constructors, "'blue'", 'packed constructor reference');
  console.log(`packed constructor reference: ${Buffer.byteLength(constructors)} bytes`);

  const richTextFile = join(skillDir, 'references', 'rich-text.md');
  if (!existsSync(richTextFile)) throw new Error(`the packed skill has no ${richTextFile}`);
  const richText = readFileSync(richTextFile, 'utf8');
  expectIncludes(richText, '# Format rich text', 'packed rich-text reference');
  expectIncludes(richText, '## em', 'packed rich-text reference');
  expectIncludes(richText, '## br', 'packed rich-text reference');
  console.log(`packed rich-text reference: ${Buffer.byteLength(richText)} bytes`);

  const styleFile = join(skillDir, 'references', 'style.md');
  if (!existsSync(styleFile)) throw new Error(`the packed skill has no ${styleFile}`);
  const style = readFileSync(styleFile, 'utf8');
  expectIncludes(style, '# Style reference', 'packed style reference');
  for (const tag of ['[measured html]', '[measured image]', '[package]']) {
    expectIncludes(style, tag, 'packed style reference');
  }
  expectExcludes(style, '{{', 'packed style reference');
  expectExcludes(style, 'llm-arch-diagram/1', 'packed style reference');
  console.log(`packed style reference: ${Buffer.byteLength(style)} bytes`);

  const constructorAudit = run('bun', ['-e', `
    import {readFileSync} from 'node:fs';
    const root = await import('llm-arch-diagram');
    const reference = readFileSync('node_modules/llm-arch-diagram/skills/draw-llm-architecture/references/constructors.md', 'utf8');
    const documented = ${JSON.stringify([...CONSTRUCTORS])};
    for (const name of documented) {
      if (typeof root[name] !== 'function') throw new Error('not exported: ' + name);
      if (!reference.includes('## ' + name)) throw new Error('not documented: ' + name);
    }
    const readme = readFileSync('node_modules/llm-arch-diagram/README.md', 'utf8');
    for (const code of root.DIAGNOSTIC_CODES) {
      if (!readme.includes(code)) throw new Error('README is missing diagnostic ' + code);
    }
    const skillText = readFileSync('node_modules/llm-arch-diagram/skills/draw-llm-architecture/SKILL.md', 'utf8');
    for (const found of skillText.matchAll(/\x60([a-z][a-z-]*\\.[a-z][a-z-]*)\x60/g)) {
      const token = found[1];
      if (token && token.includes('.') && !token.startsWith('node_modules') && /^[a-z-]+\\.[a-z-]+$/.test(token) && !root.DIAGNOSTIC_CODES.includes(token) && !['repeat.times', 'operation.side'].includes(token)) {
        throw new Error('skill names unknown diagnostic code: ' + token);
      }
    }
    if (Object.keys(root).some((key) => key.startsWith('base'))) {
      throw new Error('base factories must stay internal');
    }
    console.log('constructor and diagnostic audit: ok');
  `], CONSUMER);
  process.stdout.write(constructorAudit);

  const readme = readFileSync(join(installed, 'README.md'), 'utf8');
  expectIncludes(readme, 'llm-arch-diagram/2', 'packed README');
  expectIncludes(readme, 'palette', 'packed README');
  expectExcludes(readme, 'llm-arch-diagram/1', 'packed README');
  expectExcludes(readme, 'overrides', 'packed README');
  expectExcludes(readme, "accent: 'blue'", 'packed README');
  expectExcludes(readme, 'bunx astryx', 'packed README');
  console.log(`packed README: ${Buffer.byteLength(readme)} bytes`);

  const exampleFile = join(installed, 'examples', 'tiny-model.mjs');
  if (!existsSync(exampleFile)) throw new Error('the packed tiny-model example is missing');
  const exampleOut = join(CONSUMER, 'tiny-example');
  run('node', [exampleFile, exampleOut], CONSUMER);
  const exampleJson = join(exampleOut, 'tiny-model.json');
  const exampleHtml = join(exampleOut, 'tiny-model.html');
  const exampleCliHtml = join(exampleOut, 'tiny-model.cli.html');
  run(cli, [exampleJson, exampleCliHtml], CONSUMER);
  compareBytes(
    readFileSync(exampleCliHtml, 'utf8'),
    readFileSync(exampleHtml, 'utf8'),
    'tiny example packed CLI',
  );
  console.log('packed tiny example: ok');

  console.log(`consumer:check: ok (${CONSUMER})`);
}

try {
  main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`consumer:check: FAILED: ${message}`);
  process.exit(1);
}
