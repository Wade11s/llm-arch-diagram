/**
 * Golden check for the examples.
 *
 * Renders both examples and compares the bytes with the committed fixtures.
 * `bun examples/golden.ts --update` rewrites the fixtures, so a deliberate
 * visual change is one reviewed diff instead of a silent drift.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EXAMPLES, renderExample } from './build.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const GOLDEN = join(HERE, 'golden');
const update = process.argv.includes('--update');

mkdirSync(GOLDEN, { recursive: true });

let failed = false;
for (const example of EXAMPLES) {
  const file = join(GOLDEN, `${example.slug}.html`);
  const html = renderExample(example.slug);

  if (update) {
    writeFileSync(file, html);
    console.log(`updated ${file}`);
    continue;
  }

  let expected: string;
  try {
    expected = readFileSync(file, 'utf8');
  } catch {
    console.error(`missing golden: ${file}`);
    failed = true;
    continue;
  }

  if (expected === html) {
    console.log(`ok ${example.slug}`);
    continue;
  }

  console.error(`golden mismatch: ${file}`);
  failed = true;
}

if (failed) process.exitCode = 1;
