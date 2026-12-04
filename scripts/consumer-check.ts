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
  readonly devDependencies: Readonly<Record<string, string>>;
}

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
  const core = pkg.devDependencies['@astryxdesign/core'];
  const theme = pkg.devDependencies['@astryxdesign/theme-neutral'];
  const cli = pkg.devDependencies['@astryxdesign/cli'];
  if (core === undefined || theme === undefined || cli === undefined) {
    throw new Error('package.json must pin the Astryx devDependencies this check installs');
  }

  rmSync(CONSUMER, { recursive: true, force: true });
  mkdirSync(CONSUMER, { recursive: true });

  run('npm', ['pack', '--pack-destination', CONSUMER], ROOT);
  const tarball = join(CONSUMER, tarballName);
  if (!existsSync(tarball)) throw new Error(`npm pack wrote no ${tarballName}`);
  console.log(`packed ${basename(tarball)}`);

  writeFileSync(
    join(CONSUMER, 'package.json'),
    `${JSON.stringify({ name: 'llm-arch-diagram-consumer', private: true, type: 'module' }, null, 2)}\n`,
  );
  run(
    'bun',
    [
      'add',
      `./${tarballName}`,
      `@astryxdesign/cli@${cli}`,
      `@astryxdesign/core@${core}`,
      `@astryxdesign/theme-neutral@${theme}`,
    ],
    CONSUMER,
  );

  const docsDir = join(CONSUMER, 'docs');
  mkdirSync(docsDir, { recursive: true });
  for (const example of EXAMPLES) {
    writeFileSync(join(docsDir, `${example.slug}.json`), `${JSON.stringify(example.doc, null, 2)}\n`);
  }
  const slugs = EXAMPLES.map((example) => example.slug);

  copyFileSync(join(ROOT, 'scripts', 'consumer-render.mjs'), join(CONSUMER, 'render.mjs'));
  process.stdout.write(run('node', ['render.mjs', EXAMPLES_OUT, ...slugs], CONSUMER));

  const atlasBin = join(CONSUMER, 'node_modules', '.bin', 'llm-arch-diagram');
  for (const slug of slugs) {
    run(atlasBin, [join('docs', `${slug}.json`), join('out', `${slug}.cli.html`)], CONSUMER);
    compareBytes(
      readFileSync(join(CONSUMER, 'out', `${slug}.cli.html`), 'utf8'),
      readFileSync(join(EXAMPLES_OUT, `${slug}.html`), 'utf8'),
      `cli ${slug}`,
    );
    console.log(`cli ${slug}: matches examples/out`);
  }

  const help = run(atlasBin, ['--help'], CONSUMER);
  expectIncludes(help, 'Usage: llm-arch-diagram', 'packed CLI help');
  const unknown = spawnSync(atlasBin, ['--unknown-option'], { cwd: CONSUMER, encoding: 'utf8' });
  if (unknown.status !== 2 || !unknown.stderr.includes('Usage: llm-arch-diagram')) {
    throw new Error(`packed CLI unknown option exited ${String(unknown.status)}`);
  }
  const invalidJson = spawnSync(atlasBin, ['-', '-'], {
    cwd: CONSUMER,
    encoding: 'utf8',
    input: '{bad json',
  });
  if (invalidJson.status !== 1 || !invalidJson.stderr.includes('cannot read JSON')) {
    throw new Error('packed CLI did not reject invalid JSON');
  }
  console.log('cli help and error probes: ok');

  const astryx = join(CONSUMER, 'node_modules', '.bin', 'astryx');
  const component = run(astryx, ['component', 'DiagramComponents'], CONSUMER);
  expectIncludes(component, '# DiagramComponents', 'astryx component');
  expectIncludes(component, '### diagram', 'astryx component');
  expectIncludes(component, 'import { DiagramComponents }', 'astryx component');
  expectIncludes(component, 'palette', 'astryx component');
  expectIncludes(component, 'position', 'astryx component');
  expectIncludes(component, 'swiglu', 'astryx component');
  expectExcludes(component, 'component em br', 'astryx component');
  expectExcludes(component, '### junction', 'astryx component');
  expectExcludes(component, '### row', 'astryx component');
  expectExcludes(component, 'overrides', 'astryx component');
  expectExcludes(component, "'blue'", 'astryx component');
  console.log(`astryx component DiagramComponents: ${component.length} chars`);

  const constructorAudit = run('bun', ['-e', `
    import {readFileSync} from 'node:fs';
    const root = await import('llm-arch-diagram');
    const {DiagramComponents} = await import('llm-arch-diagram/components/DiagramComponents');
    const doc = (await import('./node_modules/llm-arch-diagram/components/DiagramComponents.doc.mjs')).default;
    const richText = await import('./node_modules/llm-arch-diagram/docs/rich-text.doc.mjs');
    const actual = Object.keys(DiagramComponents).sort();
    const documented = [...doc.components, ...richText.RICH_TEXT_FUNCTIONS].map((entry) => entry.name).sort();
    if (JSON.stringify(actual) !== JSON.stringify(documented)) {
      throw new Error(JSON.stringify({actual, documented}));
    }
    const readme = readFileSync('node_modules/llm-arch-diagram/README.md', 'utf8');
    for (const code of root.DIAGNOSTIC_CODES) {
      if (!readme.includes(code)) throw new Error('README is missing diagnostic ' + code);
    }
    if (Object.keys(root).some((key) => key.startsWith('base'))) {
      throw new Error('base factories must stay internal');
    }
    console.log('constructor and diagnostic audit: ok');
  `], CONSUMER);
  process.stdout.write(constructorAudit);

  const skillDoc = run(astryx, ['docs', 'draw-llm-architecture'], CONSUMER);
  expectIncludes(skillDoc, '# Draw an LLM architecture diagram', 'astryx docs');
  expectIncludes(skillDoc, '## 1. Choose a recipe', 'astryx docs');
  expectIncludes(skillDoc, '## 2. Author the recipe', 'astryx docs');
  expectIncludes(skillDoc, '## 3. Check and repair the recipe', 'astryx docs');
  expectIncludes(skillDoc, '## 4. Verify the recipe', 'astryx docs');
  expectIncludes(skillDoc, 'palette', 'astryx docs');
  expectIncludes(skillDoc, 'A later detail can anchor to one of those named parts', 'astryx docs');
  expectExcludes(skillDoc, 'llm-arch-diagram/1', 'astryx docs');
  expectExcludes(skillDoc, 'overrides', 'astryx docs');
  console.log(`astryx docs draw-llm-architecture: ${skillDoc.length} chars`);

  const richTextDoc = run(astryx, ['docs', 'rich-text'], CONSUMER);
  expectIncludes(richTextDoc, '# Format rich text', 'astryx rich-text docs');
  expectIncludes(richTextDoc, 'em(text)', 'astryx rich-text docs');
  expectIncludes(richTextDoc, 'br()', 'astryx rich-text docs');
  console.log(`astryx docs rich-text: ${richTextDoc.length} chars`);

  const readme = readFileSync(join(CONSUMER, 'node_modules', 'llm-arch-diagram', 'README.md'), 'utf8');
  expectIncludes(readme, 'llm-arch-diagram/2', 'packed README');
  expectIncludes(readme, 'palette', 'packed README');
  expectExcludes(readme, 'llm-arch-diagram/1', 'packed README');
  expectExcludes(readme, 'overrides', 'packed README');
  expectExcludes(readme, 'accent: \'blue\'', 'packed README');
  console.log(`packed README: ${Buffer.byteLength(readme)} bytes`);

  run(astryx, ['init', '--to', 'skills'], CONSUMER);
  const skillFile = join(CONSUMER, '.agents', 'skills', 'draw-llm-architecture', 'SKILL.md');
  if (!existsSync(skillFile)) throw new Error(`astryx init wrote no ${skillFile}`);
  const skill = readFileSync(skillFile, 'utf8');
  expectIncludes(skill, 'name: draw-llm-architecture', 'generated skill');
  expectIncludes(
    skill,
    'description: "Use when authoring or changing an LLM architecture diagram',
    'generated skill',
  );
  expectIncludes(skill, '## 1. Choose a recipe', 'generated skill');
  expectIncludes(skill, '## 2. Author the recipe', 'generated skill');
  expectIncludes(skill, '## 3. Check and repair the recipe', 'generated skill');
  expectIncludes(skill, '## 4. Verify the recipe', 'generated skill');
  expectIncludes(skill, 'A later detail can anchor to one of those named parts', 'generated skill');
  expectIncludes(skill, 'palette', 'generated skill');
  expectExcludes(skill, 'llm-arch-diagram/1', 'generated skill');
  expectExcludes(skill, 'place:', 'generated skill');
  console.log(`generated skill ${skillFile}: ${Buffer.byteLength(skill)} bytes`);

  const claudeSkillFile = join(CONSUMER, '.claude', 'skills', 'draw-llm-architecture', 'SKILL.md');
  if (!existsSync(claudeSkillFile)) throw new Error(`astryx init wrote no ${claudeSkillFile}`);
  compareBytes(readFileSync(claudeSkillFile, 'utf8'), skill, 'generated .claude skill');

  const exampleFile = join(CONSUMER, 'node_modules', 'llm-arch-diagram', 'examples', 'tiny-model.mjs');
  if (!existsSync(exampleFile)) throw new Error('the packed tiny-model example is missing');
  const exampleSource = readFileSync(exampleFile, 'utf8').trim();
  expectIncludes(skill, exampleSource, 'generated skill executable example');
  const exampleOut = join(CONSUMER, 'tiny-example');
  run('node', [exampleFile, exampleOut], CONSUMER);
  const exampleJson = join(exampleOut, 'tiny-model.json');
  const exampleHtml = join(exampleOut, 'tiny-model.html');
  const exampleCliHtml = join(exampleOut, 'tiny-model.cli.html');
  run(atlasBin, [exampleJson, exampleCliHtml], CONSUMER);
  compareBytes(
    readFileSync(exampleCliHtml, 'utf8'),
    readFileSync(exampleHtml, 'utf8'),
    'tiny example packed CLI',
  );
  console.log('generated .claude skill and packed tiny example: ok');

  console.log(`consumer:check: ok (${CONSUMER})`);
}

try {
  main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`consumer:check: FAILED: ${message}`);
  process.exit(1);
}
