import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { COMPONENT_TARGETS } from './component-targets.mjs';
import { corpusRoot } from './corpus.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index < 0 ? fallback : args[index + 1];
};
const output = resolve(PACKAGE, option('--output', '.pstack/atlas-component-fidelity/components'));
const selected = option('--samples', 'llama-3-8b,deepseek-v3').split(',').filter(Boolean);
const currentDir = resolve(PACKAGE, option('--current-dir', join(PACKAGE, 'examples', 'out')));
const currentPrefix = option('--current-prefix', '');
const CORPUS = corpusRoot(option, PACKAGE);
const dpr = Number(option('--dpr', '1'));
const landmarksPath = resolve(PACKAGE, option('--landmarks', 'scripts/brace/landmarks.json'));
const landmarks = existsSync(landmarksPath)
  ? new Map(JSON.parse(readFileSync(landmarksPath, 'utf8')).map((row) => [row.slug, row]))
  : undefined;
if (![1, 2].includes(dpr)) throw new Error('--dpr must be 1 or 2');
const viewport = { width: 2600, height: 2400, dpr };

function run(command, commandArgs, options = {}) {
  const { quiet = false, ...spawnOptions } = options;
  const result = spawnSync(command, commandArgs, {
    cwd: PACKAGE,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    ...spawnOptions,
  });
  if (result.error) throw result.error;
  if (!quiet && result.stdout) process.stdout.write(result.stdout);
  if (!quiet && result.stderr) process.stderr.write(result.stderr);
  return result;
}

function image(commandArgs, allowDifference = false) {
  const result = run('magick', commandArgs, { quiet: true });
  if (result.status !== 0 && !(allowDifference && result.status === 1)) {
    throw new Error(`magick ${commandArgs[0]} exited ${result.status}: ${result.stderr}`);
  }
  return `${result.stdout}${result.stderr}`.trim();
}

function dimensions(path) {
  const value = image(['identify', '-format', '%w %h', path]);
  const [width, height] = value.split(' ').map(Number);
  if (!Number.isFinite(width) || !Number.isFinite(height)) throw new Error(`invalid image dimensions: ${path}`);
  return { width, height };
}

function referenceHtml(slug) {
  const dir = join(CORPUS, 'reproduction', slug);
  const name = readdirSync(dir).filter((entry) => /^workbuddy__.*\.html$/.test(entry)).sort()[0];
  if (name === undefined) throw new Error(`${slug}: no workbuddy reference HTML in ${dir}`);
  return name;
}

const samples = selected.map((slug) => {
  const targets = COMPONENT_TARGETS[slug];
  if (!targets) throw new Error(`no component targets for ${slug}`);
  return {
    slug,
    reference: join(CORPUS, 'reproduction', slug, referenceHtml(slug)),
    current: join(currentDir, `${currentPrefix}${slug}.html`),
    original: join(CORPUS, 'images', `${slug}.webp`),
    output: join(output, slug),
    targets,
  };
});
for (const sample of samples) {
  for (const [label, path] of Object.entries(sample)) {
    if (!['output', 'slug', 'targets'].includes(label) && !existsSync(path)) throw new Error(`${label} not found: ${path}`);
  }
  mkdirSync(sample.output, { recursive: true });
}

for (const sample of samples) {
  if (!sample.targets.some((target) => target.reference?.landmark !== undefined)) continue;
  const row = landmarks?.get(sample.slug);
  if (row === undefined || !row.braces.some((candidate) => candidate.accepted)) {
    throw new Error(`${sample.slug}: the repeat-brace reference needs an accepted landmark in ${landmarksPath}; produce it with the command in scripts/brace/README.md`);
  }
}

const fixtureOutput = join(output, 'fixtures');
const fixtureRun = run('bun', [join(HERE, 'component-fixtures.ts'), '--output', fixtureOutput]);
if (fixtureRun.status !== 0) throw new Error('component fixture generation failed');
const fixtures = JSON.parse(readFileSync(join(fixtureOutput, 'manifest.json'), 'utf8'));
if (fixtures.some((fixture) => fixture.diagnostics.length > 0)) throw new Error('fixture diagnostics are not empty');

const browserSource = readFileSync(join(HERE, 'component-parity-browser.mjs'), 'utf8');
const config = {
  taskSpace: 'atlas-component-fidelity',
  viewport,
  samples,
  fixtures,
  fixtureOutput,
};
let taskSpaceId;
try {
  const browser = run('ego-browser', ['nodejs'], {
    input: `const CONFIG = ${JSON.stringify(config)};\n${browserSource}`,
  });
  taskSpaceId = Number(/"taskSpaceId":(\d+)/.exec(`${browser.stdout}${browser.stderr}`)?.[1]);
  if (browser.status !== 0) throw new Error(`ego-browser exited ${browser.status}`);
  if (!Number.isInteger(taskSpaceId)) throw new Error('browser did not report a TaskSpace id');
} finally {
  if (Number.isInteger(taskSpaceId)) {
    const finished = run('ego-browser', ['nodejs'], {
      input: `const task = await taskSpace(${taskSpaceId}); await task.finish({ keep: [] }); console.log({ finished: ${taskSpaceId} });`,
    });
    if (finished.status !== 0) throw new Error(`failed to finish TaskSpace ${taskSpaceId}`);
  }
}

function resolveLandmarks(sample, measurements, scale) {
  measurements.reference.targets.forEach((target) => {
    const spec = target.measurement.missing;
    if (spec?.landmark === undefined) return;
    if (landmarks === undefined || !landmarks.has(sample.slug)) {
      throw new Error(`${sample.slug}: ${spec.landmark} landmark needs ${landmarksPath}; regenerate it with scripts/brace/measure.py and pass --landmarks (see scripts/brace/README.md)`);
    }
    const entry = landmarks.get(sample.slug).braces.find((candidate) => candidate.accepted);
    if (entry === undefined) throw new Error(`${sample.slug}: no accepted brace landmark`);
    const box = entry.brace.box;
    const corner = entry.panel.corner;
    target.measurement = {
      index: -1,
      key: `landmark:${spec.landmark}`,
      tag: 'image',
      classes: '',
      rect: { x: box.x0 / scale, y: box.y0 / scale, width: box.width / scale, height: box.height / scale },
      landmark: { source: sample.original, panelCorner: { x: corner.x / scale, y: corner.y / scale } },
      textRanges: [],
      overflow: false,
    };
  });
}

function anchoredDelta(measurements, reference) {
  if (reference.landmark === undefined) return undefined;
  const panel = measurements.current.targets.find((target) => target.id === 'panel-repeat')?.measurement;
  if (panel?.rect === undefined) return undefined;
  const current = measurements.current.targets.find((target) => target.id === 'repeat-brace')?.measurement;
  if (current?.rect === undefined) return undefined;
  const currentCorner = { x: panel.rect.x, y: panel.rect.y + panel.rect.height };
  const expected = reference.landmark.panelCorner;
  const number = (value) => Number(value.toFixed(3));
  return {
    x: number((current.rect.x - currentCorner.x) - (reference.rect.x - expected.x)),
    y: number((current.rect.y - currentCorner.y) - (reference.rect.y - expected.y)),
    width: number(current.rect.width - reference.rect.width),
    height: number(current.rect.height - reference.rect.height),
  };
}

function pairTargets(measurements) {
  const references = new Map(measurements.reference.targets.map((target) => [target.id, target]));
  return measurements.current.targets.map((current) => ({
    current,
    reference: references.get(current.id),
  }));
}

function visualRect(measurement, family) {
  if (family !== 'text' || measurement.textRanges.length === 0) return measurement.rect;
  const rects = measurement.textRanges.map((range) => range.rect);
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x, y, width: right - x, height: bottom - y };
}

function cssCrop(reference, current, margin) {
  const width = Math.ceil(Math.max(reference.width, current.width) + margin * 2);
  const height = Math.ceil(Math.max(reference.height, current.height) + margin * 2);
  return { width, height };
}

function pixelCrop(rect, canvas, image, crop) {
  const cssX = Math.max(0, Math.min(canvas.width - crop.width, Math.floor(rect.x + rect.width / 2 - crop.width / 2)));
  const cssY = Math.max(0, Math.min(canvas.height - crop.height, Math.floor(rect.y + rect.height / 2 - crop.height / 2)));
  const scaleX = image.width / canvas.width;
  const scaleY = image.height / canvas.height;
  return {
    x: Math.round(cssX * scaleX),
    y: Math.round(cssY * scaleY),
    width: Math.round(crop.width * scaleX),
    height: Math.round(crop.height * scaleY),
    cssX,
    cssY,
  };
}

function cropImage(source, destination, crop) {
  image([source, '-crop', `${crop.width}x${crop.height}+${crop.x}+${crop.y}`, '+repage', '-strip', destination]);
}

const number = (value) => Number(value.toFixed(3));
const summary = [];
const missing = [];

for (const sample of samples) {
  const measurements = JSON.parse(readFileSync(join(sample.output, 'measurements.json'), 'utf8'));
  const referenceImage = dimensions(join(sample.output, 'reference.png'));
  const currentImage = dimensions(join(sample.output, 'current.png'));
  const originalImage = dimensions(sample.original);
  const originalScale = originalImage.width / measurements.reference.canvas.width;
  const expectedOriginalHeight = measurements.reference.canvas.height * originalScale;
  if (Math.abs(originalImage.height - expectedOriginalHeight) > 2) {
    throw new Error(`${sample.slug}: original/reference aspect ratios differ by more than rounding`);
  }
  if (measurements.current.devicePixelRatio !== dpr || measurements.reference.devicePixelRatio !== dpr) {
    throw new Error(`${sample.slug}: browser DPR does not match requested DPR`);
  }
  resolveLandmarks(sample, measurements, originalScale);
  const repeatScreenshotAe = image(['compare', '-metric', 'AE', join(sample.output, 'current.png'), join(sample.output, 'current-repeat.png'), 'null:'], true);
  const rows = [];

  for (const pair of pairTargets(measurements)) {
    const id = pair.current.id;
    const reference = pair.reference?.measurement;
    const current = pair.current.measurement;
    if (!reference || reference.missing || current.missing) {
      missing.push({ sample: sample.slug, id, reference: reference?.missing, current: current.missing });
      rows.push({ id, family: pair.current.family, missing: true });
      continue;
    }
    const targetOutput = join(sample.output, id);
    mkdirSync(targetOutput, { recursive: true });
    const referenceVisual = visualRect(reference, pair.current.family);
    const currentVisual = visualRect(current, pair.current.family);
    const delta = (a, b) => ({
      x: number(a.x - b.x),
      y: number(a.y - b.y),
      width: number(a.width - b.width),
      height: number(a.height - b.height),
    });
    const row = {
      id,
      family: pair.current.family,
      reference,
      current,
      delta: delta(current.rect, reference.rect),
      ...(anchoredDelta(measurements, reference) === undefined ? {} : { anchoredDelta: anchoredDelta(measurements, reference) }),
      ...(pair.current.family === 'text' ? {
        referenceVisual,
        currentVisual,
        visualDelta: delta(currentVisual, referenceVisual),
      } : {}),
    };
    if (pair.current.family !== 'marker') {
      const crop = cssCrop(referenceVisual, currentVisual, pair.current.margin);
      const referenceCrop = pixelCrop(referenceVisual, measurements.reference.canvas, referenceImage, crop);
      const currentCrop = pixelCrop(currentVisual, measurements.current.canvas, currentImage, crop);
      const originalCrop = pixelCrop(referenceVisual, measurements.reference.canvas, {
        width: originalImage.width,
        height: measurements.reference.canvas.height * originalScale,
      }, crop);
      const paths = {
        original: join(targetOutput, 'original.png'),
        originalNormalized: join(targetOutput, 'original-normalized.png'),
        reference: join(targetOutput, 'reference.png'),
        current: join(targetOutput, 'current.png'),
        side: join(targetOutput, 'side-by-side.png'),
        overlay: join(targetOutput, 'overlay.png'),
        diff: join(targetOutput, 'diff.png'),
      };
      cropImage(sample.original, paths.original, originalCrop);
      cropImage(join(sample.output, 'reference.png'), paths.reference, referenceCrop);
      cropImage(join(sample.output, 'current.png'), paths.current, currentCrop);
      image([paths.original, '-resize', `${referenceCrop.width}x${referenceCrop.height}!`, '-strip', paths.originalNormalized]);
      image([paths.originalNormalized, paths.reference, paths.current, '+append', paths.side]);
      image([paths.reference, paths.current, '-compose', 'blend', '-define', 'compose:args=50,50', '-composite', paths.overlay]);
      image([paths.reference, paths.current, '-compose', 'difference', '-composite', '-colorspace', 'Gray', '-auto-level', paths.diff]);
      row.crop = { css: crop, reference: referenceCrop, current: currentCrop, original: originalCrop };
      row.pixel = {
        ae: image(['compare', '-metric', 'AE', paths.reference, paths.current, 'null:'], true),
        rmse: image(['compare', '-metric', 'RMSE', paths.reference, paths.current, 'null:'], true),
        ssimDistortion: image(['compare', '-metric', 'SSIM', paths.reference, paths.current, 'null:'], true),
      };
    }
    rows.push(row);
  }

  const report = {
    sample: sample.slug,
    method: 'Component crops are centred independently around matching semantic elements. No non-uniform scaling is used. Pixel scores are auxiliary; geometry and style remain primary. A repeat-brace reference is the original image landmark scaled into the reference canvas; anchoredDelta compares each brace box against its own panel corner.',
    viewport,
    runCount: 1,
    originalScale: number(originalScale),
    referenceCanvas: measurements.reference.canvas,
    currentCanvas: measurements.current.canvas,
    referenceImage,
    currentImage,
    originalImage,
    repeatScreenshotAe,
    targets: rows,
  };
  writeFileSync(join(sample.output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const table = [
    '# Component comparison',
    '',
    `Sample: ${sample.slug}. DPR ${dpr}. One capture pair; repeat full-canvas AE ${repeatScreenshotAe}.`,
    '',
    '| Component | Family | Delta x, y, width, height | Anchored delta x, y, width, height | AE | RMSE |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map((row) => row.missing
      ? `| ${row.id} | ${row.family} | MISSING | | | |`
      : `| ${row.id} | ${row.family} | ${Object.values(row.visualDelta ?? row.delta).join(', ')} | ${row.anchoredDelta === undefined ? '' : Object.values(row.anchoredDelta).join(', ')} | ${row.pixel?.ae ?? ''} | ${row.pixel?.rmse ?? ''} |`),
    '',
  ].join('\n');
  writeFileSync(join(sample.output, 'report.md'), table);
  summary.push(report);
}

writeFileSync(join(output, 'summary.json'), JSON.stringify({ viewport, runCount: 1, samples: summary, missing }, null, 2) + '\n');
if (missing.length > 0) throw new Error(`component targets missing: ${JSON.stringify(missing)}`);
console.log(`component parity artifacts: ${output}`);
