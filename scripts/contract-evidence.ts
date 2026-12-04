import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { release as osRelease } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { EXAMPLES } from '../examples/build.ts';
import * as api from '../src/index.ts';
import { checkDiagram, layoutDiagram, renderDiagram } from '../src/index.ts';
import { corpusRoot } from './corpus.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const args = process.argv.slice(2);
const option = (name: string, fallback: string): string => {
  const index = args.indexOf(name);
  return index < 0 ? fallback : args[index + 1] ?? fallback;
};
const output = resolve(PACKAGE, option('--output', '.pstack/atlas-component-contract/current'));
const CORPUS = corpusRoot(option, PACKAGE);
mkdirSync(output, { recursive: true });

interface CommandResult {
  readonly command: string;
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function run(command: string, commandArgs: readonly string[], input?: string): CommandResult {
  const result = spawnSync(command, [...commandArgs], {
    cwd: PACKAGE,
    input,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return {
    command: [command, ...commandArgs].join(' '),
    status: result.status ?? -1,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function requireSuccess(result: CommandResult): CommandResult {
  if (result.status !== 0) {
    throw new Error(`${result.command} exited ${result.status}\n${result.stdout}${result.stderr}`);
  }
  return result;
}

function sha256(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

function fileHash(path: string): string {
  return sha256(readFileSync(path));
}

const build = requireSuccess(run('bun', ['run', 'build']));
writeFileSync(join(output, 'build.log'), `${build.stdout}${build.stderr}`);

const pack = requireSuccess(run('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', output]));
writeFileSync(join(output, 'pack.log'), `${pack.stdout}${pack.stderr}`);
const packRows = JSON.parse(pack.stdout) as readonly { readonly filename: string }[];
const packFilename = packRows[0]?.filename;
if (packFilename === undefined) throw new Error('npm pack returned no filename');
const tarball = join(output, basename(packFilename));

const cliHelp = run('bun', ['cli/render.ts', '--help']);
const cliUnknown = run('bun', ['cli/render.ts', '--unknown-option']);
const cliInvalid = run('bun', ['cli/render.ts', '-', '-'], '{bad json');
for (const [name, result] of Object.entries({ cliHelp, cliUnknown, cliInvalid })) {
  writeFileSync(join(output, `${name}.log`), `${result.stdout}${result.stderr}`);
}

const { DiagramComponents } = await import(
  pathToFileURL(join(PACKAGE, 'components', 'DiagramComponents.tsx')).href
) as { readonly DiagramComponents: Record<string, unknown> };
const { default: componentDoc } = await import(
  pathToFileURL(join(PACKAGE, 'components', 'DiagramComponents.doc.mjs')).href
) as { readonly default: { readonly components: readonly { readonly name: string }[] } };

const { RICH_TEXT_FUNCTIONS } = await import(
  pathToFileURL(join(PACKAGE, 'docs', 'rich-text.doc.mjs')).href
) as { readonly RICH_TEXT_FUNCTIONS: readonly { readonly name: string }[] };

const examples = EXAMPLES.map(({ slug, doc }) => {
  const placed = layoutDiagram(doc);
  const rendered = renderDiagram(doc);
  const diagnostics = checkDiagram(doc);
  const existing = readFileSync(join(PACKAGE, 'examples', 'out', `${slug}.html`), 'utf8');
  const layoutJson = `${JSON.stringify(placed, null, 2)}\n`;
  writeFileSync(join(output, `${slug}.layout.json`), layoutJson);
  const resolvedPorts = new Set(
    placed.ports.map((port) => `${port.ref.owner}#${port.ref.name}`),
  );
  const unresolvedConnectionEndpoints = placed.connections.flatMap((connection, index) =>
    [connection.from, connection.to]
      .filter((ref) => !resolvedPorts.has(`${ref.owner}#${ref.name}`))
      .map((ref) => ({ connection: index, owner: ref.owner, name: ref.name })),
  );
  return {
    slug,
    diagnostics,
    renderedDiagnostics: rendered.diagnostics,
    layoutSha256: sha256(layoutJson),
    htmlSha256: sha256(rendered.html),
    existingHtmlSha256: sha256(existing),
    matchesExistingHtml: rendered.html === existing,
    deterministic: renderDiagram(doc).html === rendered.html,
    unresolvedConnectionEndpoints,
  };
});

const documented = new Set<string>(
  [...componentDoc.components, ...RICH_TEXT_FUNCTIONS].map((entry) => entry.name),
);
const componentKeys = Object.keys(DiagramComponents).sort();
const behavior = {
  examples,
  exports: Object.keys(api).sort(),
  components: componentKeys,
  componentDoc: {
    missing: componentKeys.filter((key) => !documented.has(key)),
    extra: [...documented].filter((key) => !(key in DiagramComponents)).sort(),
  },
  cli: {
    help: { status: cliHelp.status, stdout: cliHelp.stdout, stderr: cliHelp.stderr },
    unknown: { status: cliUnknown.status, stdout: cliUnknown.stdout, stderr: cliUnknown.stderr },
    invalid: { status: cliInvalid.status, stdout: cliInvalid.stdout, stderr: cliInvalid.stderr },
  },
};

const CORPUS_FILES = [
  'images/llama-3-8b.webp',
  'images/deepseek-v3.webp',
  'reproduction/llama-3-8b/workbuddy__hy4flash-free.html',
  'reproduction/deepseek-v3/workbuddy__hy4flash-free.html',
];
const listFiles = (root: string, paths: readonly string[]): string[] =>
  requireSuccess(
    run('git', ['-C', root, 'ls-files', '--cached', '--others', '--exclude-standard', '--', ...paths], undefined),
  )
    .stdout.split('\n')
    .filter(Boolean);
const hashOf = (repo: 'package' | 'corpus', root: string, relative: string) => ({
  repo,
  path: relative,
  sha256: fileHash(join(root, relative)),
});
const files = [
  ...listFiles(PACKAGE, []).map((relative) => hashOf('package', PACKAGE, relative)),
  ...listFiles(CORPUS, CORPUS_FILES).map((relative) => hashOf('corpus', CORPUS, relative)),
].sort((a, b) => a.path.localeCompare(b.path));

const browserScript = `
const existing = (await listTaskSpaces()).find((space) => space.name === 'atlas-contract-evidence');
const task = existing ? await taskSpace(existing.id) : await taskSpace('atlas-contract-evidence');
try {
  const page = task.page('p1');
  const version = await page.evaluate(() => ({
    userAgent: navigator.userAgent,
    devicePixelRatio,
    platform: navigator.platform,
  }));
  console.log(JSON.stringify(version));
} finally {
  await task.finish({ keep: [] });
}
`;
const browser = requireSuccess(run('ego-browser', ['nodejs'], browserScript));
writeFileSync(join(output, 'browser.log'), `${browser.stdout}${browser.stderr}`);

const generatedSkill = join(
  PACKAGE,
  '.tmp/consumer/.agents/skills/draw-llm-architecture/SKILL.md',
);
const gitState = (root: string) => {
  const status = requireSuccess(run('git', ['-C', root, 'status', '--short'], undefined)).stdout;
  return {
    commit: requireSuccess(run('git', ['-C', root, 'rev-parse', 'HEAD'], undefined)).stdout.trim(),
    dirty: status.trim().length > 0,
    status: status.split('\n').filter(Boolean),
  };
};
const manifest = {
  schema: 'llm-arch-diagram.contract-evidence/2',
  recordedAt: new Date().toISOString(),
  ...gitState(PACKAGE),
  corpus: { root: CORPUS, ...gitState(CORPUS) },
  environment: {
    platform: process.platform,
    arch: process.arch,
    osRelease: osRelease(),
    node: process.version,
    bun: requireSuccess(run('bun', ['--version'], undefined)).stdout.trim(),
    ego: run('ego-browser', ['--version']),
    imageMagick: run('magick', ['-version']),
    browserStatus: browser.status,
    browser: `${browser.stdout}${browser.stderr}`.trim(),
  },
  files,
  tarball: { path: basename(tarball), sha256: fileHash(tarball) },
  generatedSkill: existsSync(generatedSkill)
    ? { path: generatedSkill, sha256: fileHash(generatedSkill) }
    : undefined,
  behavior,
  behaviorSha256: sha256(JSON.stringify(behavior)),
};
writeFileSync(join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify({
  output,
  behaviorSha256: manifest.behaviorSha256,
  tarballSha256: manifest.tarball.sha256,
  examples: examples.map((example) => ({
    slug: example.slug,
    matchesExistingHtml: example.matchesExistingHtml,
    deterministic: example.deterministic,
    diagnostics: example.diagnostics.length,
    unresolvedConnectionEndpoints: example.unresolvedConnectionEndpoints.length,
  })),
}, null, 2));
