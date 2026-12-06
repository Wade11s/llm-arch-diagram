import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const SCHEMA = 'llm-arch-diagram.corpus-parity/1';

interface Sample {
  readonly slug: string;
  readonly referenceVsOriginal: number;
  readonly currentVsOriginal: number;
  readonly currentVsReference: number;
  readonly delta: number;
  readonly pass: boolean;
  readonly referencePng: string;
  readonly originalPng: string;
  readonly currentPng: string;
}

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : process.argv[index + 1] ?? fallback;
}

function image(args: readonly string[], allowDifference = false): string {
  const result = spawnSync('magick', args, { cwd: PACKAGE, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0 && !(allowDifference && result.status === 1)) {
    throw new Error(`magick ${args[0]} exited ${result.status}: ${result.stderr}`);
  }
  return `${result.stdout}${result.stderr}`.trim();
}

function ssim(first: string, second: string): { readonly distortion: number; readonly ssim: number; readonly raw: string } {
  const raw = image(['compare', '-metric', 'SSIM', first, second, 'null:'], true);
  const match = /^([0-9.eE+-]+)\s+\(([0-9.eE+-]+)\)/.exec(raw);
  if (match === null) throw new Error(`cannot parse SSIM: ${raw}`);
  const distortion = Number(match[2]);
  if (!Number.isFinite(distortion)) throw new Error(`non-finite SSIM: ${raw}`);
  return { distortion, ssim: 1 - 2 * distortion, raw };
}

const artifacts = resolve(PACKAGE, option('--artifacts', '.pstack/corpus-census/parity-reps'));
const output = resolve(PACKAGE, option('--output', 'docs/corpus/parity.json'));
const markdown = resolve(PACKAGE, option('--markdown', 'docs/corpus/parity.md'));
const epsilon = Number(option('--epsilon', '0'));
const strict = process.argv.includes('--strict');
if (!Number.isFinite(epsilon)) throw new Error('--epsilon must be a number');
if (!existsSync(artifacts)) throw new Error(`artifacts not found: ${artifacts}`);

const samples: Sample[] = [];
for (const slug of readdirSync(artifacts).sort()) {
  const directory = join(artifacts, slug);
  const referencePng = join(directory, 'reference.png');
  const originalPng = join(directory, 'original.png');
  const currentPng = join(directory, 'current-normalized.png');
  if (![referencePng, originalPng, currentPng].every((path) => existsSync(path))) continue;
  const referenceVsOriginal = ssim(referencePng, originalPng);
  const currentVsOriginal = ssim(currentPng, originalPng);
  const currentVsReference = ssim(currentPng, referencePng);
  samples.push({
    slug,
    referenceVsOriginal: referenceVsOriginal.ssim,
    currentVsOriginal: currentVsOriginal.ssim,
    currentVsReference: currentVsReference.ssim,
    delta: currentVsOriginal.ssim - referenceVsOriginal.ssim,
    pass: currentVsOriginal.ssim >= referenceVsOriginal.ssim - epsilon,
    referencePng: relative(PACKAGE, join(PACKAGE, '.pstack', 'corpus-noise-floor', slug, 'reference.png')),
    originalPng: relative(PACKAGE, originalPng),
    currentPng: relative(PACKAGE, currentPng),
  });
}
if (samples.length === 0) throw new Error(`no complete samples under ${artifacts}`);

const report = {
  schema: SCHEMA,
  method: 'Both images are compared at the reference canvas size. ImageMagick reports normalized SSIM distortion as (1 - SSIM) / 2, so ssim = 1 - 2 * distortion. referenceVsOriginal is the reference HTML against the webp ground truth. currentVsOriginal is this library against the same webp. pass means current is within epsilon of the reference reconstruction.',
  epsilon,
  count: samples.length,
  passing: samples.filter((sample) => sample.pass).length,
  samples,
};
writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
const lines = [
  '# Corpus parity',
  '',
  `Current passes on ${report.passing} of ${report.count} samples with epsilon ${epsilon}.`,
  '',
  '| Slug | Reference vs webp | Current vs webp | Delta | Pass |',
  '| --- | ---: | ---: | ---: | --- |',
  ...samples.map((sample) => `| ${sample.slug} | ${sample.referenceVsOriginal.toFixed(4)} | ${sample.currentVsOriginal.toFixed(4)} | ${sample.delta.toFixed(4)} | ${sample.pass ? 'yes' : 'no'} |`),
  '',
];
writeFileSync(markdown, lines.join('\n'));
console.log(JSON.stringify({ output, markdown, count: report.count, passing: report.passing, epsilon, worst: [...samples].sort((first, second) => first.delta - second.delta).slice(0, 5) }, null, 2));
if (strict && report.passing !== report.count) process.exit(1);
