/**
 * Browser contract gate for llm-arch-diagram.
 * Usage: bun scripts/contract-browser.ts [--output DIR] [--dprs 1,2]
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const ROOT = resolve(PACKAGE, '../..');
const args = process.argv.slice(2);
const option = (name: string, fallback: string): string => {
  const index = args.indexOf(name);
  return index < 0 ? fallback : args[index + 1] ?? fallback;
};

const output = resolve(ROOT, option('--output', '.pstack/atlas-component-contract/browser'));
const dprs = option('--dprs', '1,2').split(',').map(Number);
if (dprs.length !== 2 || !dprs.includes(1) || !dprs.includes(2)) {
  throw new Error('--dprs must be "1,2"');
}

interface CommandResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function run(command: string, commandArgs: readonly string[], input?: string): CommandResult {
  const result = spawnSync(command, [...commandArgs], {
    cwd: PACKAGE,
    input,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return { status: result.status ?? -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

const fixturesDir = join(output, 'fixtures');
const examplesDir = join(output, 'examples');
mkdirSync(fixturesDir, { recursive: true });
mkdirSync(examplesDir, { recursive: true });

const diagnostics: { path: string; message: string; expected?: unknown; actual?: unknown }[] = [];
const report = (path: string, message: string, detail: Record<string, unknown> = {}): void => {
  diagnostics.push({ path, message, ...detail });
};

const fixtures = run('bun', [join(HERE, 'component-fixtures.ts'), '--output', fixturesDir]);
writeFileSync(join(output, 'fixtures.log'), `${fixtures.stdout}${fixtures.stderr}`);
if (fixtures.status !== 0) {
  report('fixtures/component-fixtures', `component-fixtures.ts exited ${fixtures.status}`);
}

const scenesSource = `
  process.argv = [process.argv[0], process.argv[1], '--output', ${JSON.stringify(fixturesDir)}];
  const fs = await import('node:fs/promises');
  const fixtures = await import(${JSON.stringify(pathToFileURL(join(HERE, 'component-fixtures.ts')).href)});
  const examples = await import(${JSON.stringify(pathToFileURL(join(PACKAGE, 'examples', 'build.ts')).href)});
  const api = await import(${JSON.stringify(pathToFileURL(join(PACKAGE, 'src', 'index.ts')).href)});
  const manifest = JSON.parse(await fs.readFile(${JSON.stringify(join(fixturesDir, 'manifest.json'))}, 'utf8'));
  const tokens = api.tokensFromTheme(api.diagramTheme);
  const rows = [];
  const record = (id, doc, htmlFile, html) => {
    try {
      const rendered = api.renderDiagram(doc);
      const row = {
        id,
        doc,
        html: htmlFile,
        htmlMatches: html === undefined ? true : rendered.html === html,
        diagnostics: rendered.diagnostics,
        placed: rendered.placed,
        paint: { ink: tokens.ink, accent: doc.palette.accent },
        stroke: tokens.stroke,
      };
      rows.push(row);
      return row;
    } catch (error) {
      rows.push({ id, error: String(error?.message ?? error) });
      return undefined;
    }
  };
  for (const doc of fixtures.COMPONENT_FIXTURES) {
    const entry = manifest.find((item) => item.id === doc.id);
    if (entry === undefined) {
      rows.push({ id: doc.id, error: 'fixture manifest has no row' });
      continue;
    }
    const html = await fs.readFile(entry.html, 'utf8');
    record(doc.id, doc, entry.html, html);
  }
  for (const example of examples.EXAMPLES) {
    const rendered = api.renderDiagram(example.doc);
    const file = ${JSON.stringify(examplesDir)} + '/' + example.slug + '.html';
    await fs.writeFile(file, rendered.html);
    record(example.slug, example.doc, file, undefined);
  }
  await fs.writeFile(${JSON.stringify(join(output, 'scenes.json'))}, JSON.stringify({ rows: rows.map(({ doc, ...rest }) => rest) }, null, 2) + '\\n');
`;
const scenes = run('bun', ['-e', scenesSource]);
writeFileSync(join(output, 'scenes.log'), `${scenes.stdout}${scenes.stderr}`);
if (scenes.status !== 0) {
  report('scenes/render', `scene rendering exited ${scenes.status}`);
}

interface Scene {
  readonly id: string;
  readonly html: string;
  readonly htmlMatches: boolean;
  readonly diagnostics: readonly { readonly code: string; readonly path: string; readonly message: string }[];
  readonly placed: {
    readonly width: number;
    readonly height: number;
    readonly nodes: readonly { readonly key: string; readonly part: { readonly paint: string } }[];
    readonly wires: readonly unknown[];
    readonly ports?: readonly unknown[];
    readonly connections?: readonly unknown[];
  };
  readonly paint: { readonly ink: string; readonly accent: string };
  readonly stroke: number;
  readonly error?: string;
}

const expectedIds = ['llama-3-8b', 'deepseek-v3', 'fixture-nodes', 'fixture-residuals', 'fixture-swiglu', 'fixture-moe'];
let rendered: { rows: readonly Scene[] } = { rows: [] };
try {
  rendered = JSON.parse(readFileSync(join(output, 'scenes.json'), 'utf8')) as { rows: readonly Scene[] };
} catch {
  report('scenes/render', 'scenes.json is missing or unreadable; the renderer did not produce placed geometry');
}
const sceneIds = rendered.rows.map((scene) => scene.id);
for (const id of expectedIds) {
  if (!sceneIds.includes(id)) report(`scenes/${id}`, 'scene was not rendered', { expected: id, actual: sceneIds });
}
for (const scene of rendered.rows) {
  if (scene.error !== undefined) {
    report(`scenes/${scene.id}`, `scene failed to render: ${scene.error}`);
    continue;
  }
  if (!scene.htmlMatches) {
    report(`scenes/${scene.id}/html`, 'fixture HTML differs from renderDiagram output for the same document', { expected: 'identical', actual: 'different' });
  }
  if (scene.diagnostics.length > 0) {
    for (const entry of scene.diagnostics) {
      report(`scenes/${scene.id}/${entry.path}`, `renderer diagnostic ${entry.code}: ${entry.message}`);
    }
  }
  if (scene.placed.ports === undefined || scene.placed.connections === undefined) {
    report(`scenes/${scene.id}/ports`, 'placed geometry carries no resolved ports or connections', { expected: 'ports and connections', actual: 'missing' });
  }
  if (scene.placed.wires.length !== (scene.placed.connections ?? []).length) {
    report(`scenes/${scene.id}/wires`, `placed wires ${scene.placed.wires.length} differ from connections ${scene.placed.connections?.length ?? 0}`);
  }
}

const usable = rendered.rows.filter((scene) => scene.error === undefined);
if (fixtures.status !== 0 || usable.length !== expectedIds.length) {
  writeFileSync(join(output, 'report.json'), `${JSON.stringify({ schema: 'llm-arch-diagram.browser-contract/1', dprs, diagnostics }, null, 2)}\n`);
  for (const entry of diagnostics) process.stderr.write(`${entry.path}: ${entry.message}\n`);
  process.exit(1);
}

const config = {
  output,
  dprs,
  taskSpace: 'atlas-contract-browser',
  fixtures: usable.map((scene) => ({
    id: scene.id,
    html: scene.html,
    placed: scene.placed,
    paint: scene.paint,
    stroke: scene.stroke,
  })),
  fault: usable.some((scene) => scene.id === 'fixture-nodes') ? { fixture: 'fixture-nodes', dpr: 1 } : undefined,
};
const pageScript = readFileSync(join(HERE, 'contract-browser-page.mjs'), 'utf8');
const browser = run('ego-browser', ['nodejs'], `const CONFIG = ${JSON.stringify(config)};\n${pageScript}`);
writeFileSync(join(output, 'browser.log'), `${browser.stdout}${browser.stderr}`);

const taskSpaceId = Number(/"taskSpaceId":(\d+)/.exec(`${browser.stdout}${browser.stderr}`)?.[1]);
const finished = /"finished":\d+/.test(`${browser.stdout}${browser.stderr}`);
if (Number.isInteger(taskSpaceId) && !finished) {
  const stop = run('ego-browser', ['nodejs'], `const task = await taskSpace(${taskSpaceId}); await task.finish({ keep: [] }); console.log({ finished: ${taskSpaceId} });`);
  writeFileSync(join(output, 'browser-fallback-finish.log'), `${stop.stdout}${stop.stderr}`);
}
if (browser.status !== 0) {
  report('browser/ego', `ego-browser exited ${browser.status}`);
}
if (!Number.isInteger(taskSpaceId)) {
  report('browser/taskSpace', 'browser did not report a TaskSpace id');
}

let browserReport: {
  diagnostics: readonly { path: string; message: string; expected?: unknown; actual?: unknown }[];
  faults: readonly unknown[];
  scenes: readonly unknown[];
  sequences: readonly string[];
} = {
  diagnostics: [{ path: 'browser/report', message: 'browser report is missing' }],
  faults: [],
  scenes: [],
  sequences: [],
};
try {
  browserReport = JSON.parse(readFileSync(join(output, 'browser-report.json'), 'utf8'));
} catch {
  report('browser/report', 'browser-report.json is missing or unreadable');
}
for (const entry of browserReport.diagnostics) diagnostics.push(entry);

const deterministicStructure = {
  schema: 'llm-arch-diagram.browser-contract/1',
  dprs,
  fixtures: usable.map((scene) => ({
    id: scene.id,
    htmlSha256: createHash('sha256').update(readFileSync(scene.html)).digest('hex'),
    placed: scene.placed,
    paint: scene.paint,
    stroke: scene.stroke,
  })),
  faults: browserReport.faults,
  sequences: browserReport.sequences,
  scenes: browserReport.scenes,
  diagnostics,
};
const structureSha256 = createHash('sha256').update(JSON.stringify(deterministicStructure)).digest('hex');
const reportFile = {
  schema: 'llm-arch-diagram.browser-contract/1',
  dprs,
  structureSha256,
  fixtures: usable.map((scene) => ({
    id: scene.id,
    html: scene.html,
    width: scene.placed.width,
    height: scene.placed.height,
    nodes: scene.placed.nodes.length,
    wires: scene.placed.wires.length,
    colors: { ink: scene.paint.ink, accent: scene.paint.accent },
    stroke: scene.stroke,
  })),
  faults: browserReport.faults,
  scenes: browserReport.scenes,
  diagnostics,
};
writeFileSync(join(output, 'report.json'), `${JSON.stringify(reportFile, null, 2)}\n`);

for (const entry of diagnostics) process.stderr.write(`${entry.path}: ${entry.message}\n`);
console.log(JSON.stringify({
  output,
  structureSha256,
  startingDprs: dprs,
  scenes: reportFile.fixtures.map((scene) => `${scene.id} ${scene.width}x${scene.height} ${scene.nodes}n/${scene.wires}w`),
  faults: browserReport.faults.map((fault) => `${(fault as { name: string }).name}:${(fault as { detected: boolean }).detected}:${(fault as { restored: boolean }).restored}`),
  diagnostics: diagnostics.length,
}));
process.exit(diagnostics.length === 0 ? 0 : 1);
