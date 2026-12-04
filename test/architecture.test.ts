import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SRC = new URL('../src/', import.meta.url).pathname;
const IMPORT_SPECIFIER = /(?<!['"\w])from\s*['"]([^'"]+)['"]|\bimport\s*\(?\s*['"]([^'"]+)['"]/g;
const BASE = [
  'anchors.ts',
  'base.ts',
  'connections.ts',
  'geometry.ts',
  'paint.ts',
  'ports.ts',
  'relations.ts',
];
const FORBIDDEN_BASE_SEMANTICS = /\b(?:attention|swiglu|moe|residual|router|expert)\b/i;
const MARKUP = /<(?:div|span|svg|path|marker)\b|marker-end\s*=|stroke-width\s*=|d="M/;

test('base modules do not import or name LLM composite semantics', () => {
  for (const file of BASE) {
    const source = readFileSync(join(SRC, file), 'utf8');
    expect(source.includes('/composites/')).toBe(false);
    expect(FORBIDDEN_BASE_SEMANTICS.test(source)).toBe(false);
  }
});

test('composite modules and the layout driver never emit HTML or SVG', () => {
  const files = [
    join(SRC, 'layout.ts'),
    ...readdirSync(join(SRC, 'composites')).map((file) => join(SRC, 'composites', file)),
  ];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    expect(MARKUP.test(source)).toBe(false);
    expect(/paint\s*:/.test(source)).toBe(false);
  }
});

test('composite modules do not depend on the renderer, checker, or public facade', () => {
  for (const file of readdirSync(join(SRC, 'composites'))) {
    const source = readFileSync(join(SRC, 'composites', file), 'utf8');
    expect(/from\s+['"][^'"]*(?:render|check|index)\.ts['"]/.test(source)).toBe(false);
  }
});

test('src imports nothing outside the package', () => {
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((entry) => join(SRC, entry))
    .filter((file) => file.endsWith('.ts'));

  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(IMPORT_SPECIFIER)) {
      const specifier = match[1] ?? match[2] ?? '';
      if (!specifier.startsWith('.')) {
        throw new Error(`${file} imports ${specifier}; src must stay inside the package`);
      }
    }
  }
});
