import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const FIXTURE = `${HERE}brace-outline.json`;
const TARGET = `${HERE}../src/brace-outline.ts`;

interface Fixture {
  readonly stamp: { readonly width: number; readonly height: number };
  readonly path: string;
}

const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Fixture;
if (!fixture.path.startsWith('M ') || !fixture.path.endsWith(' Z') || fixture.path.includes("'")) {
  throw new Error('brace-outline.json: path must be absolute commands that start with M and end with Z');
}

const lines = [
  'export const BRACE_OUTLINE = {',
  `  units: { width: ${fixture.stamp.width}, height: ${fixture.stamp.height} },`,
  `  path: '${fixture.path}',`,
  '} as const;',
  '',
];

const target = lines.join('\n');
if (process.argv.includes('--write')) {
  writeFileSync(TARGET, target);
  console.log(`wrote ${TARGET}`);
} else if (readFileSync(TARGET, 'utf8') !== target) {
  console.error(`${TARGET} disagrees with ${FIXTURE}; run bun run brace:build`);
  process.exit(1);
} else {
  console.log(`${TARGET} matches ${FIXTURE}`);
}
