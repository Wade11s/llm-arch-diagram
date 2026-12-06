import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { corpusRoot } from './corpus.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index < 0 ? fallback : args[index + 1];
};
const output = resolve(PACKAGE, option('--output', '.pstack/atlas-visual-parity/baseline'));
const selected = option('--samples', 'llama-3-8b,deepseek-v3').split(',').filter(Boolean);
const currentDir = resolve(PACKAGE, option('--current-dir', join(PACKAGE, 'examples', 'out')));
const currentPrefix = option('--current-prefix', '');
const CORPUS = corpusRoot(option, PACKAGE);
const viewport = { width: 2600, height: 2400, dpr: 1 };

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: PACKAGE,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  return result;
}

function image(commandArgs, allowDifference = false) {
  const result = run('magick', commandArgs);
  if (result.status !== 0 && !(allowDifference && result.status === 1)) {
    throw new Error(`magick ${commandArgs[0]} exited ${result.status}`);
  }
  return `${result.stdout}${result.stderr}`.trim();
}

function referenceHtml(slug) {
  const dir = join(CORPUS, 'reproduction', slug);
  const name = readdirSync(dir).filter((entry) => /^workbuddy__.*\.html$/.test(entry)).sort()[0];
  if (name === undefined) throw new Error(`${slug}: no workbuddy reference HTML in ${dir}`);
  return name;
}

const samples = selected.map((slug) => ({
  slug,
  reference: join(CORPUS, 'reproduction', slug, referenceHtml(slug)),
  current: join(currentDir, `${currentPrefix}${slug}.html`),
  original: join(CORPUS, 'images', `${slug}.webp`),
  output: join(output, slug),
}));
for (const sample of samples) {
  for (const [label, path] of Object.entries(sample)) {
    if (!['output', 'slug'].includes(label) && !existsSync(path)) throw new Error(`${label} not found: ${path}`);
  }
  mkdirSync(sample.output, { recursive: true });
}

const browserSource = readFileSync(join(HERE, 'visual-parity-browser.mjs'), 'utf8');
const config = {
  taskSpace: 'atlas-visual-parity',
  viewport,
  samples: samples.map(({ original, ...sample }) => sample),
};
const browser = run('ego-browser', ['nodejs'], {
  input: `const CONFIG = ${JSON.stringify(config)};\n${browserSource}`,
});
if (browser.status !== 0) throw new Error(`ego-browser exited ${browser.status}`);
const taskSpaceId = Number(/"taskSpaceId":(\d+)/.exec(`${browser.stdout}${browser.stderr}`)?.[1]);
if (!Number.isInteger(taskSpaceId)) throw new Error('browser did not report a TaskSpace id');
{
  const finished = run('ego-browser', ['nodejs'], {
    input: `const task = await taskSpace(${taskSpaceId}); await task.finish({ keep: [] }); console.log({ finished: ${taskSpaceId} });`,
  });
  if (finished.status !== 0) throw new Error(`failed to finish TaskSpace ${taskSpaceId}`);
}

const normal = (value) => (value ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const number = (value) => Number(value.toFixed(2));
const summary = [];

for (const sample of samples) {
  const geometry = JSON.parse(readFileSync(join(sample.output, 'geometry.json'), 'utf8'));
  const width = geometry.reference.canvas.width;
  const height = geometry.reference.canvas.height;
  const size = `${width}x${height}`;
  const paths = {
    original: join(sample.output, 'original.png'),
    normalized: join(sample.output, 'current-normalized.png'),
    side: join(sample.output, 'side-by-side.png'),
    overlay: join(sample.output, 'overlay.png'),
    originalOverlay: join(sample.output, 'original-overlay.png'),
    diff: join(sample.output, 'diff.png'),
  };
  image([sample.original, '-resize', `${size}!`, paths.original]);
  image([join(sample.output, 'current.png'), '-resize', `${size}!`, paths.normalized]);
  image([paths.original, paths.normalized, '+append', paths.side]);
  image([join(sample.output, 'reference.png'), paths.normalized, '-compose', 'blend', '-define', 'compose:args=50,50', '-composite', paths.overlay]);
  image([paths.original, paths.normalized, '-compose', 'blend', '-define', 'compose:args=50,50', '-composite', paths.originalOverlay]);
  image([join(sample.output, 'reference.png'), paths.normalized, '-compose', 'difference', '-composite', '-colorspace', 'Gray', '-auto-level', paths.diff]);

  const repeatScreenshotAe = image(['compare', '-metric', 'AE', join(sample.output, 'current.png'), join(sample.output, 'current-repeat.png'), 'null:'], true);
  const currentReferenceSsimDistortion = image(['compare', '-metric', 'SSIM', join(sample.output, 'reference.png'), paths.normalized, 'null:'], true);
  const originalReferenceSsimDistortion = image(['compare', '-metric', 'SSIM', paths.original, join(sample.output, 'reference.png'), 'null:'], true);

  const referenceByText = new Map();
  for (const element of geometry.reference.elements) {
    const text = normal(element.text);
    if (!text) continue;
    const entries = referenceByText.get(text) ?? [];
    entries.push(element);
    referenceByText.set(text, entries);
  }
  const scaleX = width / geometry.current.canvas.width;
  const scaleY = height / geometry.current.canvas.height;
  const rows = [];
  for (const element of geometry.current.elements) {
    const candidates = referenceByText.get(normal(element.text)) ?? [];
    if (candidates.length !== 1 || !element.text) continue;
    const reference = candidates[0];
    const current = {
      x: element.rect.x * scaleX,
      y: element.rect.y * scaleY,
      width: element.rect.width * scaleX,
      height: element.rect.height * scaleY,
    };
    rows.push({
      key: element.key,
      text: normal(element.text),
      reference: reference.rect,
      currentNormalized: Object.fromEntries(Object.entries(current).map(([key, value]) => [key, number(value)])),
      delta: {
        x: number(current.x - reference.rect.x),
        y: number(current.y - reference.rect.y),
        width: number(current.width - reference.rect.width),
        height: number(current.height - reference.rect.height),
      },
    });
  }
  const report = {
    sample: sample.slug,
    method: 'Current geometry is scaled independently on each axis to the reference canvas. Pixel scores are auxiliary evidence only.',
    viewport,
    repeatScreenshotAe,
    currentReferenceSsimDistortion,
    originalReferenceSsimDistortion,
    currentOverflow: geometry.current.elements.filter((element) => element.overflow).map((element) => element.key),
    referenceCanvas: geometry.reference.canvas,
    currentCanvas: geometry.current.canvas,
    geometry: rows,
  };
  writeFileSync(join(sample.output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const table = [
    '# Geometry comparison',
    '',
    `Sample: ${sample.slug}. Coordinates are normalized to ${size}.`,
    '',
    '| Key | Reference rect | Current rect | Delta x, y, width, height |',
    '| --- | --- | --- | --- |',
    ...rows.map((row) => {
      const rect = (value) => [value.x, value.y, value.width, value.height].map((part) => number(part)).join(', ');
      return `| ${row.key} | ${rect(row.reference)} | ${rect(row.currentNormalized)} | ${rect(row.delta)} |`;
    }),
    '',
  ].join('\n');
  writeFileSync(join(sample.output, 'geometry.md'), table);
  summary.push(report);
}

writeFileSync(join(output, 'summary.json'), JSON.stringify({ viewport, samples: summary }, null, 2) + '\n');
console.log(`visual parity artifacts: ${output}`);
