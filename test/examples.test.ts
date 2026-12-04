import { describe, expect, test } from 'bun:test';

import { deepseekV3 } from '../examples/deepseek-v3.ts';
import { llama3_8b } from '../examples/llama-3-8b.ts';
import {
  checkDiagram,
  layoutDiagram,
  parseDiagram,
  renderDiagram,
} from '../src/index.ts';
import type { DiagramDoc, PlacedDiagram, PlacedNode } from '../src/index.ts';

const EXAMPLES: readonly { readonly slug: string; readonly doc: DiagramDoc }[] = [
  { slug: 'llama-3-8b', doc: llama3_8b },
  { slug: 'deepseek-v3', doc: deepseekV3 },
];

function placed(doc: DiagramDoc): PlacedDiagram {
  return layoutDiagram(doc);
}

function find(value: PlacedDiagram, key: string): PlacedNode {
  const node = value.nodes.find((entry) => entry.key === key);
  if (node === undefined) throw new Error(`missing ${key}`);
  return node;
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
      expect(rendered.placed.width).toBe(2000);
    }
  });

  test('both examples are 2000px wide with a content-derived height', () => {
    for (const example of EXAMPLES) {
      const value = placed(example.doc);
      expect(value.width).toBe(2000);
      expect(value.height).toBeGreaterThan(1500);
      expect(value.height).toBeLessThan(2400);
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
    expect(html).toContain('parameters are active');
    expect(html).toContain('per inference step');
  });
});

describe('reference structure', () => {
  test('both examples hold two residuals, two bypass wires, and a repeated panel', () => {
    for (const [index, example] of EXAMPLES.entries()) {
      const value = placed(example.doc);
      const plusses = value.nodes.filter((node) => node.key.endsWith('#plus'));
      const bypasses = value.wires.filter((wire) => wire.kind === 'residual');
      const brace = find(value, 'blocks#brace');
      const count = find(value, 'blocks#count');

      expect(plusses).toHaveLength(2);
      expect(bypasses).toHaveLength(2);
      expect(brace.part.paint).toBe('brace');
      expect(count.part.paint).toBe('text');
      if (count.part.paint !== 'text') throw new Error('repeat count missing');
      expect(JSON.stringify(count.part.runs)).toContain(index === 0 ? '32' : '61');

      const panels = value.nodes.filter((node) => node.kind === 'stack');
      expect(panels.map((node) => node.key).sort()).toEqual(['blocks', 'decoder']);
    }
  });

  test('the side input presses on the panel border and enters horizontally', () => {
    const value = placed(llama3_8b);
    const rope = find(value, 'rope').rect;
    const attention = find(value, 'attention').rect;
    const panel = find(value, 'blocks').rect;
    const side = value.wires.filter((wire) => wire.kind === 'side');

    expect(rope.x).toBeLessThan(panel.x);
    expect(rope.x + rope.width).toBeLessThan(attention.x);
    expect(rope.y + rope.height).toBeGreaterThan(attention.y);
    expect(rope.y).toBeLessThan(attention.y + attention.height);
    expect(side.map((wire) => [wire.from, wire.to])).toEqual([['rope', 'attention']]);
    const points = side[0]?.points ?? [];
    expect(new Set(points.map((point) => point.y)).size).toBe(1);
  });

  test('the residual lane stays inside the repeat panel', () => {
    for (const example of EXAMPLES) {
      const value = placed(example.doc);
      const panel = find(value, 'blocks').rect;
      for (const wire of value.wires.filter((entry) => entry.kind === 'residual')) {
        const lane = wire.points[1];
        expect(lane?.x).toBeGreaterThan(panel.x + panel.width / 2);
        expect(lane?.x).toBeLessThan(panel.x + panel.width);
      }
    }
  });

  test('both details enter the right band in declaration order and stay in bounds', () => {
    const value = placed(deepseekV3);
    const panels = ['ffn-detail', 'moe-detail'].map((key) => find(value, key));

    expect(panels[0]?.rect.y).toBeLessThan(panels[1]?.rect.y ?? 0);
    for (const panel of panels) {
      expect(panel.kind).toBe('detail');
      expect(panel.rect.x + panel.rect.width).toBe(1980);
      const parts = panel.key === 'ffn-detail'
        ? ['swiglu-input', 'swiglu-output']
        : ['moe-router', 'shared-expert', 'routed-expert'];
      for (const key of parts) {
        const part = find(value, key).rect;
        expect(part.x).toBeGreaterThanOrEqual(panel.rect.x);
        expect(part.y).toBeGreaterThanOrEqual(panel.rect.y);
        expect(part.x + part.width).toBeLessThanOrEqual(panel.rect.x + panel.rect.width);
        expect(part.y + part.height).toBeLessThanOrEqual(panel.rect.y + panel.rect.height);
      }
    }
  });

  test('DeepSeek anchors the SwiGLU detail to the shared expert inside the MoE detail', () => {
    const value = placed(deepseekV3);
    const swiglu = find(value, 'ffn-detail');
    const moe = find(value, 'moe-detail');
    const leader = value.wires.find(
      (wire) => wire.kind === 'detail' && wire.to === 'ffn-detail',
    );

    expect(leader?.from).toBe('shared-expert');
    expect(swiglu.rect.y).toBeLessThan(moe.rect.y);
    expect(String(deepseekV3.details[0]?.anchor)).toBe('shared-expert');
    expect(String(deepseekV3.details[1]?.anchor)).toBe('moe');

    const expert = find(value, 'shared-expert').rect;
    expect(expert.y).toBeGreaterThan(moe.rect.y);
    expect(expert.y + expert.height).toBeLessThan(moe.rect.y + moe.rect.height);
  });

  test('the dense-block note refers to the repeated stack', () => {
    const value = placed(deepseekV3);
    const note = deepseekV3.notes.find((entry) => entry.id === 'dense-blocks-note');
    expect(String(note?.anchor)).toBe('blocks');
    expect(value.wires.find((wire) => wire.from === 'dense-blocks-note')?.to).toBe('blocks');
  });

  test('the MoE badges use reference-sized pills in their attachment slots', () => {
    const value = placed(deepseekV3);
    const shared = find(value, 'shared-expert').rect;
    const routed = find(value, 'routed-expert').rect;
    const sharedBadge = find(value, 'shared-expert#badge').rect;
    const routedBadge = find(value, 'routed-expert#badge').rect;

    for (const [expert, badge] of [[shared, sharedBadge], [routed, routedBadge]] as const) {
      expect(expert.y + expert.height - badge.y).toBeLessThanOrEqual(8);
      expect(badge.y).toBeLessThanOrEqual(expert.y + expert.height + 2);
      expect(badge.width).toBe(54);
    }
    expect(sharedBadge.x + sharedBadge.width).toBe(shared.x + shared.width);
    expect(routedBadge.x + routedBadge.width).toBe(routed.x + routed.width - 12);
  });

  test('no leader in either example carries an arrowhead', () => {
    for (const example of EXAMPLES) {
      const html = renderDiagram(example.doc).html;
      const leaders = (html.match(/<path class="atlas-wire[^>]*>/g) ?? []).filter(
        (path) => path.includes('atlas-wire--detail') || path.includes('atlas-wire--note'),
      );

      expect(leaders.length).toBeGreaterThan(0);
      for (const leader of leaders) expect(leader).not.toContain('marker-end');
    }
  });

  test('every box and text node keeps its runs in one inline wrapper', () => {
    for (const example of EXAMPLES) {
      const html = renderDiagram(example.doc).html;
      const wrapped = layoutDiagram(example.doc).nodes.filter(
        (node) => node.part.paint === 'box' || node.part.paint === 'text',
      );

      expect(html.match(/class="atlas-runs"/g)?.length).toBe(wrapped.length);
    }
  });

  test('the DeepSeek savings note sits under the MoE panel and is right-aligned', () => {
    const value = placed(deepseekV3);
    const panel = find(value, 'moe-detail').rect;
    const savings = find(value, 'savings-note').rect;

    expect(deepseekV3.notes.find((entry) => entry.id === 'savings-note')?.position).toBe('below');
    expect(deepseekV3.notes.find((entry) => entry.id === 'savings-note')?.align).toBe('end');
    expect(savings.y).toBeGreaterThan(panel.y + panel.height);
    expect(savings.x + savings.width).toBe(panel.x + panel.width);
  });
});

describe('determinism', () => {
  test('both examples render identical bytes twice', () => {
    for (const example of EXAMPLES) {
      const first = renderDiagram(example.doc);
      const second = renderDiagram(parseDiagram(JSON.parse(JSON.stringify(example.doc))));
      expect(second.html).toBe(first.html);
      expect(JSON.stringify(second.placed)).toBe(JSON.stringify(first.placed));
    }
  });
});
