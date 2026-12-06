import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DEFAULT_METRICS } from '../src/metrics.ts';
import { DEFAULT_TOKENS } from '../src/theme.ts';

const ROOT = new URL('..', import.meta.url).pathname;
const STYLE = join(ROOT, 'skills', 'draw-llm-architecture', 'references', 'style.md');
const MEASUREMENTS = join(ROOT, 'scripts', 'style-measurements.json');
const SOURCE_TAGS = ['[measured html]', '[measured image]', '[package]'];

function numbers(value: unknown, out: number[] = []): number[] {
  if (typeof value === 'number') out.push(value);
  else if (value !== null && typeof value === 'object') {
    for (const entry of Object.values(value)) numbers(entry, out);
  }
  return out;
}

test('every number in style.md comes from the measurement table or the package defaults', () => {
  expect(existsSync(STYLE)).toBe(true);
  expect(existsSync(MEASUREMENTS)).toBe(true);
  const text = readFileSync(STYLE, 'utf8');
  const allowed = new Set<number>([
    ...numbers(DEFAULT_METRICS),
    ...numbers(DEFAULT_TOKENS),
    ...numbers(JSON.parse(readFileSync(MEASUREMENTS, 'utf8'))),
  ]);
  const tokens = [...text.matchAll(/\d+/g)];
  expect(tokens.length).toBeGreaterThan(20);
  const unsourced = tokens
    .filter((match) => !allowed.has(Number(match[0])))
    .map((match) => {
      const line = text.slice(0, match.index ?? 0).split('\n').length;
      return `${match[0]} at line ${String(line)}`;
    });
  expect(unsourced).toEqual([]);
});

test('every number in style.md carries a source tag before the next number', () => {
  const text = readFileSync(STYLE, 'utf8');
  const tokens = [...text.matchAll(/\d+/g)];
  const untagged = tokens
    .filter((match, index) => {
      const start = (match.index ?? 0) + match[0].length;
      const end = index + 1 < tokens.length ? tokens[index + 1]?.index ?? text.length : text.length;
      const window = text.slice(start, end);
      return !SOURCE_TAGS.some((tag) => window.includes(tag));
    })
    .map((match) => {
      const line = text.slice(0, match.index ?? 0).split('\n').length;
      return `${match[0]} at line ${String(line)}`;
    });
  expect(untagged).toEqual([]);
  for (const tag of SOURCE_TAGS) expect(text).toContain(tag);
});

test('style.md is generated from the JSDoc in src/author.ts', () => {
  const author = readFileSync(join(ROOT, 'src', 'author.ts'), 'utf8');
  expect(author).toContain('export const STYLE_GUIDANCE');
  const start = author.indexOf('export const STYLE_GUIDANCE');
  const guidance = author.slice(start, author.indexOf('} as const;', start));
  const literal = guidance
    .split('\n')
    .filter((line) => /\d/.test(line.replace(/\{\{[^}]*\}\}/g, '')))
    .map((line) => line.trim());
  expect(literal).toEqual([]);
  const style = readFileSync(STYLE, 'utf8');
  for (const heading of ['## Title', '## Notes', '## Panels', '## Badges', '## Leaders']) {
    expect(style).toContain(heading);
  }
  expect(style).not.toContain('{{');
});
