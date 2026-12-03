import { describe, expect, test } from 'bun:test';

import { deepseekV3 } from '../examples/deepseek-v3.ts';
import { llama3_8b } from '../examples/llama-3-8b.ts';
import {
  DEFAULT_METRICS,
  checkDiagram,
  diagram,
  layoutDiagram,
  operation,
  parseDiagram,
  renderDiagram,
  stack,
} from '../src/index.ts';
import type { DiagramDoc, PlacedDiagram } from '../src/index.ts';

const EXAMPLES: readonly { readonly slug: string; readonly doc: DiagramDoc }[] = [
  { slug: 'llama-3-8b', doc: llama3_8b },
  { slug: 'deepseek-v3', doc: deepseekV3 },
];

function placed(doc: DiagramDoc): PlacedDiagram {
  return layoutDiagram(doc);
}

describe('reference documents', () => {
  test('both examples survive the unknown-JSON boundary unchanged', () => {
    for (const example of EXAMPLES) {
      const roundTripped = parseDiagram(JSON.parse(JSON.stringify(example.doc)));
      expect(JSON.stringify(roundTripped)).toBe(JSON.stringify(example.doc));
    }
  });

  test('both examples place and render with zero diagnostics', () => {
    for (const example of EXAMPLES) {
      expect(checkDiagram(example.doc)).toEqual([]);
      const rendered = renderDiagram(example.doc);
      expect(rendered.diagnostics).toEqual([]);
      expect(rendered.html.startsWith('<!doctype html>')).toBe(true);
    }
  });

  test('Llama keeps every main-spine label and both residual additions', () => {
    const html = renderDiagram(llama3_8b).html;

    for (const label of [
      'Llama 3 (<em>8B</em>)',
      'Linear output layer',
      'Final RMSNorm',
      'Feed forward',
      'RMSNorm 2',
      'RMSNorm 1',
      'Token embedding layer',
      'Tokenized text',
      'RoPE',
      'Sample input text',
    ]) {
      expect(html).toContain(label);
    }

    expect(html).toContain('Masked <em>grouped-query</em><br>attention');
    expect(html).toContain('<em>32</em> ×');
    expect(html.match(/atlas-operator/g)?.length).toBeGreaterThanOrEqual(3);
  });

  test('Llama keeps the SwiGLU detail and the annotation set', () => {
    const html = renderDiagram(llama3_8b).html;

    expect(html).toContain('SiLU activation');
    expect(html).toContain('>×<');
    expect(html).toContain('atlas-wire--detail');

    for (const label of [
      'Vocabulary size of <em>128k</em>',
      '<em>32</em> heads',
      'Hidden layer',
      'dimension of <em>14,336</em>',
      'Embedding',
      'dimension of <em>4,096</em>',
      'Native context',
      '<em>8,192</em> tokens',
    ]) {
      expect(html).toContain(label);
    }
  });

  test('DeepSeek keeps the MoE spine, the partial RoPE, and the repeat count', () => {
    const html = renderDiagram(deepseekV3).html;

    for (const label of [
      'DeepSeek-V3 (<em>671B</em>)',
      'Linear output layer',
      'Final RMSNorm',
      'MoE',
      'RMSNorm 2',
      'RMSNorm 1',
      'Token embedding layer',
      'Tokenized text',
      'Partial RoPE',
      'Sample input text',
    ]) {
      expect(html).toContain(label);
    }

    expect(html).toContain('Multi-head <em>latent</em><br>attention');
    expect(html).toContain('<em>61</em> ×');
  });

  test('DeepSeek keeps the SwiGLU and MoE details with badges and every note', () => {
    const html = renderDiagram(deepseekV3).html;

    expect(html).toContain('Feed forward (SwiGLU) module');
    expect(html).toContain('SiLU activation');
    expect(html).toContain('atlas-ellipsis');
    expect(html).toContain('>1<');
    expect(html).toContain('>256<');
    expect(html).toContain('MoE layer');
    expect(html).toContain('Router');

    for (const label of [
      'Vocabulary size of <em>129k</em>',
      'Intermediate hidden',
      'layer dimension of',
      '<em>2,048</em>',
      '<em>128</em> heads',
      'dimension of <em>7,168</em>',
      'YaRN context',
      '<em>128k</em> tokens',
      '<em>4k RoPE base</em>',
      'First <em>3</em> blocks use',
      'hidden size <em>18,432</em>',
      'instead of MoE',
    ]) {
      expect(html).toContain(label);
    }

    expect(html).toContain('atlas-bullet');
    expect(html).toContain('Resource savings:');
    expect(html).toContain('Model size is <em>671B</em>');
    expect(html).toContain('active per token');
    expect(html).toContain('parameters are active per inference step');
  });
});

describe('reference structure', () => {
  test('both examples hold two residuals, two bypass wires, and a repeated panel', () => {
    for (const [index, example] of EXAMPLES.entries()) {
      const value = placed(example.doc);
      const plusses = value.nodes.filter((node) => node.key.endsWith('#plus'));
      const bypasses = value.wires.filter((wire) => wire.kind === 'residual');
      const brace = value.nodes.find((node) => node.key === 'blocks#brace');
      const count = value.nodes.find((node) => node.key === 'blocks#count');

      expect(plusses).toHaveLength(2);
      expect(bypasses).toHaveLength(2);
      expect(brace?.part.paint).toBe('brace');
      expect(count?.part.paint).toBe('text');
      if (count?.part.paint !== 'text') throw new Error('repeat count missing');
      expect(JSON.stringify(count.part.runs)).toContain(index === 0 ? '32' : '61');

      const panels = value.nodes.filter((node) => node.kind === 'stack');
      expect(panels.map((node) => node.key).sort()).toEqual(['blocks', 'decoder']);
    }
  });

  test('each side input lives in the one reserved lane outside both panels', () => {
    const value = placed(llama3_8b);
    const rope = value.nodes.find((node) => node.key === 'rope');
    const attention = value.nodes.find((node) => node.key === 'attention');
    const block = value.nodes.find((node) => node.key === 'blocks');
    const side = value.wires.filter((wire) => wire.kind === 'side');

    expect(rope).toBeDefined();
    expect(attention).toBeDefined();
    expect(block).toBeDefined();
    if (rope === undefined || attention === undefined || block === undefined) return;

    expect(rope.rect.x + rope.rect.width).toBeLessThan(block.rect.x);
    expect(rope.rect.y + rope.rect.height).toBeGreaterThan(attention.rect.y);
    expect(rope.rect.y).toBeLessThan(attention.rect.y + attention.rect.height);
    expect(side.map((wire) => [wire.from, wire.to])).toEqual([['rope', 'attention']]);
    const points = side[0]?.points ?? [];
    expect(new Set(points.map((point) => point.y)).size).toBe(1);
  });

  test('the side lane and the left note lane are separate columns', () => {
    const value = placed(llama3_8b);
    const note = value.nodes.find((node) => node.key === 'context-note');
    const rope = value.nodes.find((node) => node.key === 'rope');
    const block = value.nodes.find((node) => node.key === 'blocks');

    expect(note).toBeDefined();
    expect(rope).toBeDefined();
    expect(block).toBeDefined();
    if (note === undefined || rope === undefined || block === undefined) return;

    expect(note.rect.x + note.rect.width).toBeLessThanOrEqual(rope.rect.x);
    expect(rope.rect.x + rope.rect.width).toBeLessThan(block.rect.x);
  });

  test('every authored detail body is placed under its own detail panel', () => {
    const value = placed(deepseekV3);
    const detailIds = ['ffn-detail', 'moe-detail'];

    for (const id of detailIds) {
      const panel = value.nodes.find((node) => node.key === id);
      expect(panel?.kind).toBe('detail');
      if (panel === undefined) continue;
      const children = value.nodes.filter(
        (node) => node.key.startsWith(`${id}#`) && node.part.paint !== 'none',
      );
      expect(children.length).toBeGreaterThan(0);
      for (const child of children) {
        expect(child.rect.x).toBeGreaterThanOrEqual(panel.rect.x);
        expect(child.rect.y).toBeGreaterThanOrEqual(panel.rect.y);
        expect(child.rect.x + child.rect.width).toBeLessThanOrEqual(
          panel.rect.x + panel.rect.width,
        );
        expect(child.rect.y + child.rect.height).toBeLessThanOrEqual(
          panel.rect.y + panel.rect.height,
        );
      }
    }

    const swigluParts = value.nodes
      .filter((node) => node.key.startsWith('ffn-detail#swiglu-'))
      .map((node) => node.key);
    expect(swigluParts).toContain('ffn-detail#swiglu-multiply');
    expect(swigluParts).toContain('ffn-detail#swiglu-input');

    const moeBadges = value.nodes
      .filter((node) => node.key.startsWith('moe-detail#moe-') && node.part.paint === 'badge')
      .map((node) => (node.part.paint === 'badge' ? node.part.text : ''));
    expect(moeBadges).toEqual(['1', '256']);
  });
});

describe('reviewed visual semantics', () => {
  test('every box and text node keeps its runs in one block wrapper', () => {
    for (const example of EXAMPLES) {
      const html = renderDiagram(example.doc).html;
      const wrapped = layoutDiagram(example.doc).nodes.filter(
        (node) => node.part.paint === 'box' || node.part.paint === 'text',
      );

      expect(html.match(/class="atlas-runs"/g)?.length).toBe(wrapped.length);
      expect(html).not.toMatch(/atlas-align--(?:center|start)"[^>]*>[^<]*<br>/);
    }
  });

  test('no dashed leader in either example points with an arrowhead', () => {
    for (const example of EXAMPLES) {
      const html = renderDiagram(example.doc).html;
      const leaders = (html.match(/<path class="atlas-wire[^>]*>/g) ?? []).filter(
        (path) => path.includes('atlas-wire--detail') || path.includes('atlas-wire--note'),
      );

      expect(leaders.length).toBeGreaterThan(0);
      for (const leader of leaders) expect(leader).not.toContain('marker-end');
    }
  });

  test('the MoE badges sit outside their expert boxes', () => {
    const value = placed(deepseekV3);
    const panel = value.nodes.find((node) => node.key === 'moe-detail');
    const experts = ['moe-detail#moe-shared', 'moe-detail#moe-routed'];

    expect(panel).toBeDefined();
    for (const key of experts) {
      const expert = value.nodes.find((node) => node.key === key);
      const badge = value.nodes.find((node) => node.key === `${key}-badge`);
      expect(expert).toBeDefined();
      expect(badge).toBeDefined();
      if (expert === undefined || badge === undefined) continue;

      expect(badge.rect.y).toBeGreaterThanOrEqual(expert.rect.y + expert.rect.height);
      expect(badge.rect.x + badge.rect.width).toBe(expert.rect.x + expert.rect.width);
      expect(badge.rect.height).toBeGreaterThan(0);
    }
  });

  test('the DeepSeek savings note stays in the right detail area', () => {
    const value = placed(deepseekV3);
    const panel = value.nodes.find((node) => node.key === 'moe-detail');
    const savings = value.nodes.find((node) => node.key === 'savings-note');

    expect(deepseekV3.notes.find((note) => note.id === 'savings-note')?.place).toBe('detail');
    expect(panel).toBeDefined();
    expect(savings).toBeDefined();
    if (panel === undefined || savings === undefined) return;

    expect(savings.rect.x).toBe(panel.rect.x);
    expect(savings.rect.y).toBeGreaterThan(panel.rect.y + panel.rect.height);
  });
});

describe('repeated stack side lane regression', () => {
  test('a side operation in a repeated stack stays out of the repeat brace', () => {
    const value = diagram({
      id: 'lane-probe',
      title: ['Lane probe'],
      accent: 'blue',
      main: [
        stack({
          id: 'outer-panel',
          tone: 'neutral',
          children: [
            stack({
              id: 'inner-panel',
              tone: 'contrast',
              repeat: { times: 4 },
              children: [
                operation({
                  id: 'inner-attention',
                  role: 'attention',
                  label: ['Attention'],
                  side: { id: 'inner-rope', label: ['RoPE'] },
                }),
              ],
            }),
          ],
        }),
      ],
    });

    const placedValue = placed(value);
    const rope = placedValue.nodes.find((node) => node.key === 'inner-rope');
    const brace = placedValue.nodes.find((node) => node.key === 'inner-panel#brace');
    const count = placedValue.nodes.find((node) => node.key === 'inner-panel#count');

    expect(checkDiagram(value)).toEqual([]);
    expect(rope).toBeDefined();
    expect(brace).toBeDefined();
    expect(count).toBeDefined();
    if (rope === undefined || brace === undefined || count === undefined) return;

    expect(rope.rect.x + rope.rect.width).toBeLessThan(brace.rect.x);
    expect(rope.rect.x).toBeLessThan(count.rect.x);
    expect(rope.rect.width).toBe(DEFAULT_METRICS.columns.side);
  });

  test('the side lane does not move when a nested repeat count changes', () => {
    const build = (times: number): PlacedDiagram =>
      layoutDiagram(
        diagram({
          id: 'lane-probe',
          title: ['Lane probe'],
          accent: 'blue',
          main: [
            stack({
              id: 'outer-panel',
              tone: 'neutral',
              children: [
                stack({
                  id: 'inner-panel',
                  tone: 'contrast',
                  repeat: { times },
                  children: [
                    operation({
                      id: 'inner-attention',
                      role: 'attention',
                      label: ['Attention'],
                      side: { id: 'inner-rope', label: ['RoPE'] },
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      );

    const four = build(4);
    const sixty = build(60);
    const rope = (value: PlacedDiagram) =>
      value.nodes.find((node) => node.key === 'inner-rope')?.rect;

    expect(rope(sixty)).toEqual(rope(four));
  });
});
