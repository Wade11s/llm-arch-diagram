// Full-corpus parity: SSIM(library render, WebP) against SSIM(reference HTML, WebP)
// for all 132 references, using the normalized images visual:parity produced.
//
// Usage:
//   bun scripts/corpus-parity-full.ts --artifacts .pstack/atlas-visual-parity/full
//
// referenceVsOriginal comes from docs/corpus/noise-floor.json, which measured the
// same comparison on the same reference screenshots. currentVsOriginal is measured
// here. Both use `magick compare -metric SSIM`, so ssim = 1 - 2 * distortion.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const SCHEMA = 'llm-arch-diagram.corpus-parity/1';

interface NoiseRow {
  readonly slug: string;
  readonly ssim: number;
  readonly canvas: { readonly width: number; readonly height: number };
}

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : process.argv[index + 1] ?? fallback;
}

function magick(args: readonly string[]): string {
  const result = spawnSync('magick', args, { cwd: PACKAGE, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0 && result.status !== 1) throw new Error(`magick ${args[0]} exited ${result.status}: ${result.stderr}`);
  return `${result.stdout}${result.stderr}`.trim();
}

function ssim(first: string, second: string): { readonly distortion: number; readonly ssim: number; readonly raw: string } {
  const raw = magick(['compare', '-metric', 'SSIM', first, second, 'null:']);
  const match = /^([0-9.eE+-]+)\s+\(([0-9.eE+-]+)\)/.exec(raw);
  if (match === null) throw new Error(`cannot parse SSIM: ${raw}`);
  const distortion = Number(match[2]);
  if (!Number.isFinite(distortion)) throw new Error(`non-finite SSIM: ${raw}`);
  return { distortion, ssim: 1 - 2 * distortion, raw };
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

function summarize(values: readonly number[]): Record<string, number> {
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

const artifacts = resolve(PACKAGE, option('--artifacts', '.pstack/atlas-visual-parity/full'));
const noisePath = resolve(PACKAGE, option('--noise', 'docs/corpus/noise-floor.json'));
const output = resolve(PACKAGE, option('--output', 'docs/corpus/parity.json'));
const markdown = resolve(PACKAGE, option('--markdown', 'docs/corpus/parity.md'));
const epsilon = Number(option('--epsilon', '0'));
if (!existsSync(artifacts)) throw new Error(`artifacts not found: ${artifacts}`);
const noise = JSON.parse(readFileSync(noisePath, 'utf8')) as { rows: readonly NoiseRow[] };
const noiseBySlug = new Map(noise.rows.map((row) => [row.slug, row]));

async function ssimAsync(first: string, second: string): Promise<{ distortion: number; ssim: number; raw: string }> {
  const proc = Bun.spawn(['magick', 'compare', '-metric', 'SSIM', first, second, 'null:'], { cwd: PACKAGE, stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  const status = await proc.exited;
  if (status !== 0 && status !== 1) throw new Error(`magick compare exited ${status}: ${stderr}`);
  const raw = `${stdout}${stderr}`.trim();
  const match = /^([0-9.eE+-]+)\s+\(([0-9.eE+-]+)\)/.exec(raw);
  if (match === null) throw new Error(`cannot parse SSIM: ${raw}`);
  const distortion = Number(match[2]);
  if (!Number.isFinite(distortion)) throw new Error(`non-finite SSIM: ${raw}`);
  return { distortion, ssim: 1 - 2 * distortion, raw };
}

const slugs = readdirSync(artifacts).sort().filter((slug) => {
  const directory = join(artifacts, slug);
  return ['current-normalized.png', 'original.png', 'reference.png'].every((name) => existsSync(join(directory, name)));
});
const rows: {
  slug: string;
  referenceVsOriginal: number;
  currentVsOriginal: number;
  delta: number;
  pass: boolean;
  referencePng: string;
  originalPng: string;
  currentPng: string;
}[] = [];
const concurrency = Number(option('--concurrency', '4'));
let cursor = 0;
async function worker(): Promise<void> {
  while (cursor < slugs.length) {
    const slug = slugs[cursor++]!;
    const directory = join(artifacts, slug);
    const known = noiseBySlug.get(slug);
    if (known === undefined) throw new Error(`${slug}: no noise-floor row`);
    const measured = await ssimAsync(join(directory, 'current-normalized.png'), join(directory, 'original.png'));
    rows.push({
      slug,
      referenceVsOriginal: known.ssim,
      currentVsOriginal: measured.ssim,
      delta: measured.ssim - known.ssim,
      pass: measured.ssim >= known.ssim - epsilon,
      referencePng: relative(PACKAGE, join(PACKAGE, '.pstack', 'corpus-noise-floor', slug, 'reference.png')),
      originalPng: relative(PACKAGE, join(directory, 'original.png')),
      currentPng: relative(PACKAGE, join(directory, 'current-normalized.png')),
    });
    console.log(JSON.stringify({ slug, reference: Number(known.ssim.toFixed(4)), current: Number(measured.ssim.toFixed(4)), delta: Number((measured.ssim - known.ssim).toFixed(4)) }));
  }
}
await Promise.all(Array.from({ length: Math.max(1, concurrency) }, () => worker()));
rows.sort((first, second) => first.slug.localeCompare(second.slug));
if (rows.length === 0) throw new Error(`no complete samples under ${artifacts}`);

const reference = summarize(rows.map((row) => row.referenceVsOriginal));
const current = summarize(rows.map((row) => row.currentVsOriginal));
const delta = summarize(rows.map((row) => row.delta));
const worst = [...rows].sort((first, second) => first.delta - second.delta);
const report = {
  schema: SCHEMA,
  method:
    'Both images are compared at the reference canvas size. ImageMagick reports normalized SSIM distortion as (1 - SSIM) / 2, so ssim = 1 - 2 * distortion. referenceVsOriginal is the reference HTML against the WebP ground truth, reused from docs/corpus/noise-floor.json. currentVsOriginal is this library against the same WebP.',
  epsilon,
  count: rows.length,
  passing: rows.filter((row) => row.pass).length,
  epsilonForAll: Math.max(...rows.map((row) => Math.max(0, row.referenceVsOriginal - row.currentVsOriginal))),
  distributions: { referenceVsOriginal: reference, currentVsOriginal: current, delta },
  rows,
};
writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);

const percent = (value: number): string => value.toFixed(4);
const lines = [
  '# Corpus parity',
  '',
  `${rows.length} references, device pixel ratio 1, reference canvas size. \`delta\` is current minus the reference recreation; 0 would mean the library renders as close to the WebP as the HTML recreation does.`,
  '',
  '| Distribution | min | p25 | median | p75 | max | mean |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  `| Reference HTML vs WebP | ${percent(reference.min)} | ${percent(reference.p25)} | ${percent(reference.median)} | ${percent(reference.p75)} | ${percent(reference.max)} | ${percent(reference.mean)} |`,
  `| Library vs WebP | ${percent(current.min)} | ${percent(current.p25)} | ${percent(current.median)} | ${percent(current.p75)} | ${percent(current.max)} | ${percent(current.mean)} |`,
  `| Delta | ${percent(delta.min)} | ${percent(delta.p25)} | ${percent(delta.median)} | ${percent(delta.p75)} | ${percent(delta.max)} | ${percent(delta.mean)} |`,
  '',
  `At epsilon 0, ${report.passing} of ${rows.length} pass. The epsilon that would pass all ${rows.length} is ${percent(report.epsilonForAll)}.`,
  '',
  'The largest deficits:',
  '',
  '| Slug | Reference vs WebP | Library vs WebP | Delta |',
  '| --- | ---: | ---: | ---: |',
  ...worst.slice(0, 12).map((row) => `| ${row.slug} | ${percent(row.referenceVsOriginal)} | ${percent(row.currentVsOriginal)} | ${percent(row.delta)} |`),
  '',
  '| Slug | Reference vs WebP | Library vs WebP | Delta | Pass |',
  '| --- | ---: | ---: | ---: | --- |',
  ...rows.map((row) => `| ${row.slug} | ${percent(row.referenceVsOriginal)} | ${percent(row.currentVsOriginal)} | ${percent(row.delta)} | ${row.pass ? 'yes' : 'no'} |`),
  '',
];
writeFileSync(markdown, lines.join('\n'));
console.log(JSON.stringify({ output, markdown, count: rows.length, passing: report.passing, epsilonForAll: report.epsilonForAll, distributions: report.distributions }, null, 2));
