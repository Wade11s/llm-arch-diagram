/**
 * Clean-consumer check.
 *
 * Proves the package a stranger installs: build and pack it, install the
 * tarball into a throwaway app under `.tmp/consumer`, then use only public
 * entry points. The app imports the root and the DiagramComponents subpath
 * with plain Node, parses and renders both real examples (zero diagnostics,
 * byte deterministic), matches `examples/out`, runs the packed CLI, reads the
 * Astryx component and Skill docs, and runs `astryx init --to skills` to
 * materialize the draw-llm-architecture Skill.
 *
 * Reruns replace `.tmp/consumer` and nothing else. The artifacts stay for a
 * reviewer or a fresh agent to inspect.
 */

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

  // 1. A fresh consumer directory. The committed examples/out is the reference.
  rmSync(CONSUMER, { recursive: true, force: true });
  mkdirSync(CONSUMER, { recursive: true });

  // 2. Pack. `prepack` builds, so the tarball carries the current dist.
  run('npm', ['pack', '--pack-destination', CONSUMER], ROOT);
  const tarball = join(CONSUMER, tarballName);
  if (!existsSync(tarball)) throw new Error(`npm pack wrote no ${tarballName}`);
  console.log(`packed ${basename(tarball)}`);

  // 3. The consumer app: the tarball plus the Astryx peers it reads.
  writeFileSync(
    join(CONSUMER, 'package.json'),
    `${JSON.stringify({ name: 'atlas-diagram-consumer', private: true, type: 'module' }, null, 2)}\n`,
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

  // 4. Real example documents, serialized at the public JSON boundary.
  const docsDir = join(CONSUMER, 'docs');
  mkdirSync(docsDir, { recursive: true });
  for (const example of EXAMPLES) {
    writeFileSync(join(docsDir, `${example.slug}.json`), `${JSON.stringify(example.doc, null, 2)}\n`);
  }
  const slugs = EXAMPLES.map((example) => example.slug);

  // 5. Plain Node against the packed package.
  copyFileSync(join(ROOT, 'scripts', 'consumer-render.mjs'), join(CONSUMER, 'render.mjs'));
  process.stdout.write(run('node', ['render.mjs', EXAMPLES_OUT, ...slugs], CONSUMER));

  // 6. The packed CLI, compared byte for byte.
  const atlasBin = join(CONSUMER, 'node_modules', '.bin', 'atlas-diagram');
  for (const slug of slugs) {
    run(atlasBin, [join('docs', `${slug}.json`), join('out', `${slug}.cli.html`)], CONSUMER);
    compareBytes(
      readFileSync(join(CONSUMER, 'out', `${slug}.cli.html`), 'utf8'),
      readFileSync(join(EXAMPLES_OUT, `${slug}.html`), 'utf8'),
      `cli ${slug}`,
    );
    console.log(`cli ${slug}: matches examples/out`);
  }

  // 7. The Astryx docs an app reads from the installed tarball.
  const astryx = join(CONSUMER, 'node_modules', '.bin', 'astryx');
  const component = run(astryx, ['component', 'DiagramComponents'], CONSUMER);
  expectIncludes(component, '# DiagramComponents', 'astryx component');
  expectIncludes(component, '### diagram', 'astryx component');
  expectIncludes(component, 'import { DiagramComponents }', 'astryx component');
  console.log(`astryx component DiagramComponents: ${component.length} chars`);

  const skillDoc = run(astryx, ['docs', 'draw-llm-architecture'], CONSUMER);
  expectIncludes(skillDoc, '# Draw an LLM architecture diagram', 'astryx docs');
  expectIncludes(skillDoc, '## Author the document', 'astryx docs');
  expectIncludes(skillDoc, '## Check and render', 'astryx docs');
  expectIncludes(skillDoc, '## Verify', 'astryx docs');
  console.log(`astryx docs draw-llm-architecture: ${skillDoc.length} chars`);

  // 8. The documented init path, and the Skill it writes.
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
  expectIncludes(skill, '## Author the document', 'generated skill');
  expectIncludes(skill, '## Check and render', 'generated skill');
  expectIncludes(skill, '## Verify', 'generated skill');
  expectIncludes(skill, 'main-column node or a detail panel', 'generated skill');
  console.log(`generated skill ${skillFile}: ${Buffer.byteLength(skill)} bytes`);

  console.log(`consumer:check: ok (${CONSUMER})`);
}

try {
  main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`consumer:check: FAILED: ${message}`);
  process.exit(1);
}
