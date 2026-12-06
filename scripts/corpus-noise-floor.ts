import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { corpusRoot } from './corpus.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const SCHEMA = 'llm-arch-diagram.corpus-noise-floor/1';
const DEFAULT_CENSUS = join(PACKAGE, 'docs', 'corpus', 'census.json');
const DEFAULT_OUTPUT = join(PACKAGE, 'docs', 'corpus', 'noise-floor.json');
const DEFAULT_ARTIFACTS = join(PACKAGE, '.pstack', 'corpus-noise-floor');

interface Canvas {
  readonly width: number;
  readonly height: number;
}

interface CensusRow {
  readonly slug: string;
  readonly referenceHtml: string;
  readonly image: string;
  readonly canvas: Canvas;
}

interface Census {
  readonly rows: readonly CensusRow[];
}

interface NoiseRow {
  readonly slug: string;
  readonly canvas: Canvas;
  readonly original: { readonly width: number; readonly height: number; readonly scale: number };
  readonly referencePng: string;
  readonly originalPng: string;
  readonly metric: 'SSIM';
  readonly raw: string;
  readonly distortion: number;
  readonly normalizedDistortion: number;
  readonly ssim: number;
}

interface NoiseFloor {
  readonly schema: string;
  readonly corpus: string;
  readonly count: number;
  readonly method: string;
  readonly rows: readonly NoiseRow[];
  readonly summary: {
    readonly ssim: { readonly min: number; readonly p25: number; readonly median: number; readonly p75: number; readonly max: number; readonly mean: number };
    readonly distortion: { readonly min: number; readonly p25: number; readonly median: number; readonly p75: number; readonly max: number; readonly mean: number };
  };
}

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : process.argv[index + 1] ?? fallback;
}

function run(command: string, args: readonly string[], options: { readonly allowDifference?: boolean } = {}): string {
  const result = spawnSync(command, args, {
    cwd: PACKAGE,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !(options.allowDifference === true && result.status === 1)) {
    throw new Error(`${command} ${args[0]} exited ${result.status}: ${result.stderr}`);
  }
  return `${result.stdout}${result.stderr}`.trim();
}

function image(args: readonly string[], allowDifference = false): string {
  return run('magick', args, { allowDifference });
}

function dimensions(path: string): { readonly width: number; readonly height: number } {
  const value = image(['identify', '-format', '%w %h', path]);
  const [width, height] = value.split(/\s+/).map(Number);
  if (!Number.isFinite(width) || !Number.isFinite(height)) throw new Error(`invalid image dimensions: ${path}`);
  return { width, height };
}

function parseSsim(raw: string): { readonly distortion: number; readonly normalizedDistortion: number; readonly ssim: number } {
  const match = /^([0-9.eE+-]+)\s+\(([0-9.eE+-]+)\)/.exec(raw);
  if (match === null) throw new Error(`cannot parse SSIM output: ${raw}`);
  const distortion = Number(match[1]);
  const normalizedDistortion = Number(match[2]);
  if (!Number.isFinite(distortion) || !Number.isFinite(normalizedDistortion)) {
    throw new Error(`non-finite SSIM output: ${raw}`);
  }
  return { distortion, normalizedDistortion, ssim: 1 - 2 * normalizedDistortion };
}

function quantile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const first = sorted[lower] ?? 0;
  const second = sorted[upper] ?? first;
  return first + (second - first) * (position - lower);
}

function summarize(values: readonly number[]): NoiseFloor['summary']['ssim'] {
  const sorted = [...values].sort((first, second) => first - second);
  return {
    min: sorted[0] ?? 0,
    p25: quantile(sorted, 0.25),
    median: quantile(sorted, 0.5),
    p75: quantile(sorted, 0.75),
    max: sorted.at(-1) ?? 0,
    mean: sorted.reduce((sum, value) => sum + value, 0) / Math.max(1, sorted.length),
  };
}

const corpus = corpusRoot(option, PACKAGE);
const censusPath = resolve(PACKAGE, option('--census', DEFAULT_CENSUS));
const output = resolve(PACKAGE, option('--output', DEFAULT_OUTPUT));
const artifacts = resolve(PACKAGE, option('--artifacts', DEFAULT_ARTIFACTS));
const resume = process.argv.includes('--resume');
const selected = option('--samples', '').split(',').filter(Boolean);
const census = JSON.parse(readFileSync(censusPath, 'utf8')) as Census;
const rows = selected.length === 0 ? census.rows : census.rows.filter((row) => selected.includes(row.slug));
if (rows.length === 0) throw new Error('no census rows selected');
for (const row of rows) {
  if (!existsSync(join(corpus, row.referenceHtml))) throw new Error(`missing reference HTML: ${row.referenceHtml}`);
  if (!existsSync(join(corpus, row.image))) throw new Error(`missing original image: ${row.image}`);
}

mkdirSync(artifacts, { recursive: true });
const samples = rows.map((row) => ({
  slug: row.slug,
  reference: join(corpus, row.referenceHtml),
  image: join(corpus, row.image),
  canvas: row.canvas,
  output: join(artifacts, row.slug),
}));
const pending = resume ? samples.filter((sample) => !existsSync(join(sample.output, 'reference.png'))) : samples;
if (pending.length > 0) {
  const browserSource = readFileSync(join(HERE, 'corpus-noise-floor-browser.mjs'), 'utf8');
  const config = {
    taskSpace: 'corpus-noise-floor',
    viewport: { width: 2000, height: Math.max(2400, ...samples.map((sample) => sample.canvas.height)) },
    samples: pending,
  };
  const browser = spawnSync('ego-browser', ['nodejs'], {
    cwd: PACKAGE,
    input: `const CONFIG = ${JSON.stringify(config)};\n${browserSource}`,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  const browserOutput = `${browser.stdout ?? ''}${browser.stderr ?? ''}`;
  if (browser.stdout) process.stdout.write(browser.stdout);
  if (browser.stderr) process.stderr.write(browser.stderr);
  if (browser.error) throw browser.error;
  const taskSpaceId = Number(/"taskSpaceId":(\d+)/.exec(browserOutput)?.[1]);
  if (browser.status !== 0 || !Number.isInteger(taskSpaceId)) throw new Error(`ego-browser exited ${browser.status}`);
  const finished = spawnSync('ego-browser', ['nodejs'], {
    cwd: PACKAGE,
    input: `const task = await taskSpace(${taskSpaceId}); await task.finish({ keep: [] }); console.log({ finished: ${taskSpaceId} });`,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  if (finished.stdout) process.stdout.write(finished.stdout);
  if (finished.stderr) process.stderr.write(finished.stderr);
  if (finished.status !== 0) throw new Error(`failed to finish TaskSpace ${taskSpaceId}`);
}

const measured: NoiseRow[] = [];
for (const sample of samples) {
  const referencePng = join(sample.output, 'reference.png');
  const originalPng = join(sample.output, 'original.png');
  if (!existsSync(referencePng)) throw new Error(`missing reference screenshot: ${referencePng}`);
  image([sample.image, '-resize', `${sample.canvas.width}x${sample.canvas.height}!`, '-strip', originalPng]);
  const original = dimensions(originalPng);
  const raw = image(['compare', '-metric', 'SSIM', referencePng, originalPng, 'null:'], true);
  const score = parseSsim(raw);
  measured.push({
    slug: sample.slug,
    canvas: sample.canvas,
    original: { ...original, scale: original.width / sample.canvas.width },
    referencePng: relative(PACKAGE, referencePng),
    originalPng: relative(PACKAGE, originalPng),
    metric: 'SSIM',
    raw,
    ...score,
  });
}

const report: NoiseFloor = {
  schema: SCHEMA,
  corpus: relative(PACKAGE, corpus),
  count: measured.length,
  method: 'Reference HTML is rendered at its repro-canvas size. The WebP is resized to the same size. ImageMagick reports normalized SSIM distortion as (1 - SSIM) / 2, so ssim = 1 - 2 * distortion and higher is better.',
  rows: measured,
  summary: {
    ssim: summarize(measured.map((row) => row.ssim)),
    distortion: summarize(measured.map((row) => row.distortion)),
  },
};
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ output, count: measured.length, summary: report.summary }, null, 2));
