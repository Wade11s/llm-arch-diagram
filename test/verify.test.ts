import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  MIN_TEXT_CONTRAST,
  br,
  detail,
  diagram,
  em,
  moe,
  note,
  operation,
  renderDiagram,
  residual,
  stack,
  swiglu,
  verifyHtml,
} from '../src/index.ts';
import type { DiagramDoc } from '../src/index.ts';

function fixture(): DiagramDoc {
  return diagram({
    id: 'verify-fixture',
    title: ['Verify ', em('fixture')],
    palette: { title: '#0076ba', accent: '#0076ba', repeat: '#929292' },
    main: [
      stack({
        id: 'decoder',
        tier: 'outer',
        children: [
          operation({ id: 'output', role: 'output', label: ['Linear output layer'] }),
          stack({
            id: 'blocks',
            tier: 'repeat',
            repeat: { brace: true, label: [em('4'), ' ×'] },
            children: [
              residual({
                id: 'ffn-residual',
                children: [
                  operation({ id: 'ffn', role: 'ffn', label: ['Feed forward'] }),
                  operation({ id: 'norm-2', role: 'norm', label: ['RMSNorm 2'] }),
                ],
              }),
              residual({
                id: 'attention-residual',
                children: [
                  operation({
                    id: 'attention',
                    role: 'attention',
                    label: ['Masked ', em('grouped-query'), br(), 'attention'],
                    side: { id: 'rope', label: ['RoPE'] },
                  }),
                  operation({ id: 'norm-1', role: 'norm', label: ['RMSNorm 1'] }),
                ],
              }),
            ],
          }),
          operation({ id: 'embedding', role: 'embedding', label: ['Token embedding layer'] }),
        ],
      }),
      operation({ id: 'text', role: 'io', label: ['Tokenized text'] }),
    ],
    details: [
      detail({
        id: 'ffn-detail',
        anchor: 'ffn',
        title: ['Feed forward'],
        tone: 'neutral',
        body: swiglu({
          id: 'swiglu',
          input: { id: 'swiglu-input', label: ['Linear layer'] },
          activation: { id: 'swiglu-activation', label: ['SiLU activation'] },
          gate: { id: 'swiglu-gate', label: ['Linear layer'] },
          output: { id: 'swiglu-output', label: ['Linear layer'] },
        }),
      }),
      detail({
        id: 'moe-detail',
        anchor: 'attention',
        title: ['MoE layer'],
        tone: 'accent',
        body: moe({
          id: 'moe-body',
          router: { id: 'moe-router', label: ['Router'] },
          shared: { id: 'shared-expert', label: ['Feed forward'], badge: '1' },
          routed: { id: 'routed-expert', label: ['Feed forward'], badge: '256' },
        }),
      }),
    ],
    notes: [
      note({ id: 'heads', anchor: 'attention', position: 'above-right', align: 'end', text: [em('32'), ' heads'] }),
      note({ id: 'context', anchor: 'blocks', position: 'left', text: ['Native context', br(), em('8,192'), ' tokens'] }),
      note({
        id: 'hidden',
        anchor: 'ffn-detail',
        position: 'below',
        align: 'end',
        text: ['Hidden layer', br(), 'dimension of ', em('14,336')],
      }),
      note({
        id: 'savings',
        anchor: 'moe-detail',
        position: 'below',
        align: 'end',
        text: [em('Resource savings:')],
        bullets: [['Model size is ', em('671B')]],
      }),
    ],
    entrance: ['Sample input text'],
  });
}

const plain = renderDiagram(fixture()).html;

function topOf(source: string, key: string): number {
  const match = new RegExp(`data-key="${key}"[^>]*style="[^"]*top: (\\d+)px`).exec(source);
  return Number(match?.[1] ?? Number.NaN);
}

function moveTop(source: string, key: string, delta: number): string {
  return source.replace(
    new RegExp(`(data-key="${key}"[^>]*style="[^"]*top: )(\\d+)(px)`),
    (_match, head: string, top: string, tail: string) => `${head}${Number(top) + delta}${tail}`,
  );
}

function shiftWireY(source: string, key: string, fromY: number, toY: number): string {
  return source.replace(
    new RegExp(`(<path[^>]*(?:data-from="${key}"|data-to="${key}")[^>]*d=")([^"]*)(")`, 'g'),
    (_match, head: string, d: string, tail: string) =>
      `${head}${d.replace(new RegExp(` (\\d+) ${fromY}\\b`, 'g'), (_point, x: string) => ` ${x} ${toY}`)}${tail}`,
  );
}

function tamperPaintOrder(source: string): string {
  return source.replace('.atlas-panel {\n        z-index: 0;', '.atlas-panel {\n        z-index: 3;');
}

function tamperRunsLayout(source: string): string {
  return source.replace(
    '<span class="atlas-runs">Masked <em>grouped-query</em><br>attention</span>',
    'Masked <em>grouped-query</em><br>attention',
  );
}

function tamperTextEmphasis(source: string): string {
  return source.replace(
    '.atlas-node em { font-style: normal; font-weight: inherit; color: var(--atlas-doc-accent); }',
    '.atlas-node em { font-style: normal; font-weight: inherit; }',
  );
}

function tamperBadgeOverlap(source: string): string {
  return moveTop(source, 'routed-expert#badge', -40);
}

function tamperConnectionMarker(source: string): string {
  return source.replace(
    /(<path class="atlas-wire atlas-wire--note" data-from="savings" data-to="moe-detail" d="[^"]*") \/>/,
    '$1 marker-end="url(#atlas-arrow-ink)" />',
  );
}

function tamperTextContrast(source: string): string {
  return source.replace(
    'class="atlas-node atlas-text atlas-text--ink atlas-align--center" data-key="verify-fixture#entrance"',
    'class="atlas-node atlas-text atlas-text--muted atlas-align--center" data-key="verify-fixture#entrance"',
  );
}

function tamperRelationBand(source: string): string {
  const bottoms = [...source.matchAll(/data-key="[^"]+"[^>]*style="[^"]*top: (\d+)px; width: \d+px; height: (\d+)px/g)]
    .map((match) => Number(match[1]) + Number(match[2]));
  const bottom = Math.max(...bottoms);
  const nextTop = bottom + 20;
  return source
    .replace(
      /<main class="atlas" style="width: 2000px; height: \d+px"/,
      `<main class="atlas" style="width: 2000px; height: ${nextTop + 400}px"`,
    )
    .replace(
      /(data-key="savings"[^>]*style="[^"]*top: )(\d+)(px)/,
      (_match, head: string, _top: string, tail: string) => `${head}${nextTop}${tail}`,
    )
    .replace(/(data-from="savings" data-to="moe-detail" d="M \d+ )\d+/, `$1${nextTop}`);
}

function tamperDomOverlap(source: string): string {
  const fromY = topOf(source, 'swiglu#multiply') + 27;
  return shiftWireY(moveTop(source, 'swiglu#multiply', 40), 'swiglu#multiply', fromY, fromY + 40);
}

const CASES = [
  { code: 'paint.order', tamper: tamperPaintOrder },
  { code: 'runs.layout', tamper: tamperRunsLayout },
  { code: 'text.emphasis', tamper: tamperTextEmphasis },
  { code: 'badge.overlap', tamper: tamperBadgeOverlap },
  { code: 'connection.marker', tamper: tamperConnectionMarker },
  { code: 'text.contrast', tamper: tamperTextContrast },
  { code: 'relation.band', tamper: tamperRelationBand },
  { code: 'layout.overlap', tamper: tamperDomOverlap },
] as const;

describe('verifyHtml', () => {
  test('the examples/out documents have no findings', () => {
    for (const slug of ['llama-3-8b', 'deepseek-v3']) {
      const html = readFileSync(join(import.meta.dir, '..', 'examples', 'out', `${slug}.html`), 'utf8');
      expect(verifyHtml(html).diagnostics).toEqual([]);
    }
  });

  test('the untouched fixture has no findings', () => {
    expect(verifyHtml(plain).diagnostics).toEqual([]);
  });

  test('MIN_TEXT_CONTRAST states the WCAG large-text ratio', () => {
    expect(MIN_TEXT_CONTRAST).toBe(3);
  });

  for (const { code, tamper } of CASES) {
    test(`catches ${code}`, () => {
      const tampered = tamper(plain);
      expect(tampered).not.toBe(plain);
      const codes = verifyHtml(tampered).diagnostics.map((diagnostic) => diagnostic.code);
      expect(codes).toContain(code);
    });
  }
});
