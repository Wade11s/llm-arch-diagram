// Prepares the two normalized images corpus-parity needs from a visual:parity
// artifact tree: the WebP resized to the reference canvas, and the current
// screenshot resized to the same box.
//
// Usage:
//   bun scripts/corpus-parity-images.ts --artifacts .pstack/atlas-visual-parity/full

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { corpusRoot } from './corpus.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : process.argv[index + 1] ?? fallback;
}

function magick(args: readonly string[]): string {
  const result = spawnSync('magick', args, { cwd: PACKAGE, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`magick ${args[0]} exited ${result.status}: ${result.stderr}`);
  return `${result.stdout}${result.stderr}`.trim();
}

const corpus = corpusRoot(option, PACKAGE);
const artifacts = resolve(PACKAGE, option('--artifacts', '.pstack/atlas-visual-parity/full'));
if (!existsSync(artifacts)) throw new Error(`artifacts not found: ${artifacts}`);

const rows: { slug: string; canvas: { width: number; height: number } }[] = [];
for (const slug of readdirSync(artifacts).sort()) {
  const directory = join(artifacts, slug);
  const geometryPath = join(directory, 'geometry.json');
  if (!existsSync(geometryPath)) continue;
  const geometry = JSON.parse(readFileSync(geometryPath, 'utf8')) as { reference: { canvas: { width: number; height: number } } };
  const { width, height } = geometry.reference.canvas;
  const original = join(directory, 'original.png');
  const normalized = join(directory, 'current-normalized.png');
  magick([join(corpus, 'images', `${slug}.webp`), '-resize', `${width}x${height}!`, '-strip', original]);
  magick([join(directory, 'current.png'), '-resize', `${width}x${height}!`, normalized]);
  rows.push({ slug, canvas: { width, height } });
}
console.log(JSON.stringify({ artifacts, count: rows.length }, null, 2));
