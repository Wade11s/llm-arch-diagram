/**
 * Build both real examples into `examples/out/`.
 *
 * The build is the artifact a reviewer reruns: it writes one standalone HTML
 * file per example through the public renderer and prints the canvas size.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DiagramDoc } from '../src/index.ts';
import { renderDiagram } from '../src/index.ts';
import { deepseekV3 } from './deepseek-v3.ts';
import { llama3_8b } from './llama-3-8b.ts';

export interface Example {
  readonly slug: string;
  readonly doc: DiagramDoc;
}

export const EXAMPLES: readonly Example[] = [
  { slug: 'llama-3-8b', doc: llama3_8b },
  { slug: 'deepseek-v3', doc: deepseekV3 },
];

const HERE = dirname(fileURLToPath(import.meta.url));

export function renderExample(slug: string): string {
  const example = EXAMPLES.find((entry) => entry.slug === slug);
  if (example === undefined) throw new Error(`unknown example: ${slug}`);
  return renderDiagram(example.doc).html;
}

if (import.meta.main) {
  const out = join(HERE, 'out');
  mkdirSync(out, { recursive: true });
  for (const example of EXAMPLES) {
    const { html, placed } = renderDiagram(example.doc);
    const file = join(out, `${example.slug}.html`);
    writeFileSync(file, html);
    console.log(`${file} ${placed.width}x${placed.height}`);
  }
}
