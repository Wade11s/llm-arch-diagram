import { describe, expect, test } from 'bun:test';

import {
  DEFAULT_METRICS,
  br,
  checkDiagram,
  detail,
  diagram,
  em,
  junction,
  layoutDiagram,
  moe,
  note,
  operation,
  residual,
  row,
  stack,
  swiglu,
} from '../src/index.ts';
import type {
  DiagramDoc,
  FlowNode,
  NonEmpty,
  PlacedDiagram,
  PlacedNode,
  Rect,
  Wire,
} from '../src/index.ts';

function doc(main: NonEmpty<FlowNode>, extra: Partial<Parameters<typeof diagram>[0]> = {}): DiagramDoc {
  return diagram({ id: 'doc', title: ['Doc'], accent: 'blue', main, ...extra });
}

function placed(docValue: DiagramDoc): PlacedDiagram {
  return layoutDiagram(docValue);
}

function byId(placedValue: PlacedDiagram, id: string): PlacedNode {
  const found = placedValue.nodes.find((node) => node.key === id);
  if (found === undefined) throw new Error(`no placed node ${id}`);
  return found;
}

function container(placedValue: PlacedDiagram, id: string, kind: PlacedNode['kind']): PlacedNode {
  const found = placedValue.nodes.find((node) => node.id === id && node.kind === kind);
  if (found === undefined) throw new Error(`no ${kind} ${id}`);
  return found;
}

function wires(placedValue: PlacedDiagram, kind: Wire['kind']): readonly Wire[] {
  return placedValue.wires.filter((wire) => wire.kind === kind);
}

function inside(area: Rect, outer: Rect): boolean {
  return (
    area.x >= outer.x &&
    area.y >= outer.y &&
    area.x + area.width <= outer.x + outer.width &&
    area.y + area.height <= outer.y + outer.height
  );
}

function intersects(first: Rect, second: Rect): boolean {
  return (
    Math.min(first.x + first.width, second.x + second.width) > Math.max(first.x, second.x) &&
    Math.min(first.y + first.height, second.y + second.height) > Math.max(first.y, second.y)
  );
}

const attention = operation({ id: 'attn', role: 'attention', label: ['Self ', em('attention')] });
const ffn = operation({ id: 'ffn', role: 'ffn', label: ['SwiGLU FFN'], tone: 'muted' });

describe('main column', () => {
  test('document order runs top to bottom and flow arrows point up', () => {
    const value = placed(
      doc([
        operation({ id: 'out', role: 'io', label: ['Logits'] }),
        attention,
        operation({ id: 'input', role: 'io', label: ['Tokens'] }),
      ]),
    );

    const out = byId(value, 'out');
    const attn = byId(value, 'attn');
    const input = byId(value, 'input');

    expect(out.rect.y).toBeLessThan(attn.rect.y);
    expect(attn.rect.y).toBeLessThan(input.rect.y);
    expect(out.rect.x).toBe(attn.rect.x);

    const flows = wires(value, 'flow');
    const intoAttention = flows.find((wire) => wire.from === 'input' && wire.to === 'attn');
    expect(intoAttention).toBeDefined();

    const points = intoAttention?.points ?? [];
    const first = points[0];
    const last = points[points.length - 1];
    expect(first).toBeDefined();
    expect(last).toBeDefined();
    expect(last?.x).toBe(attn.rect.x + Math.round(attn.rect.width / 2));
    expect(last?.y).toBe(attn.rect.y + attn.rect.height);
    expect((last?.y ?? 0) < (first?.y ?? 0)).toBe(true);
  });

  test('operations use the io height and the operation height', () => {
    const value = placed(
      doc([
        operation({ id: 'a', role: 'attention', label: ['A'] }),
        operation({ id: 'b', role: 'io', label: ['B'] }),
      ]),
    );

    expect(byId(value, 'a').rect.height).toBe(DEFAULT_METRICS.node.operationHeight);
    expect(byId(value, 'b').rect.height).toBe(DEFAULT_METRICS.node.ioHeight);
  });

  test('a junction is a square box centred in the column', () => {
    const value = placed(
      doc([
        junction({ id: 'plus', operator: 'add' }),
        operation({ id: 'below', role: 'generic', label: ['Below'] }),
      ]),
    );

    const plus = byId(value, 'plus');
    expect(plus.rect.width).toBe(DEFAULT_METRICS.node.junctionSize);
    expect(plus.rect.height).toBe(DEFAULT_METRICS.node.junctionSize);
    expect(plus.part).toEqual({ paint: 'operator', operator: 'add' });
  });

  test('a stack paints a panel and keeps its children inside with the repeat brace and count', () => {
    const value = placed(
      doc([
        stack({
          id: 'layers',
          tone: 'contrast',
          repeat: { times: 32 },
          children: [attention, ffn],
        }),
        operation({ id: 'input', role: 'io', label: ['Tokens'] }),
      ]),
    );

    const panel = container(value, 'layers', 'stack');
    const attn = byId(value, 'attn');
    const count = value.nodes.find((node) => node.key === 'layers#count');
    const brace = value.nodes.find((node) => node.key === 'layers#brace');

    expect(panel.part).toEqual({ paint: 'panel', tone: 'contrast', dashed: false });
    expect(inside(attn.rect, panel.rect)).toBe(true);
    expect(count?.part.paint).toBe('text');
    expect(brace?.part.paint).toBe('brace');

    if (count?.part.paint !== 'text' || brace === undefined || count === undefined) {
      throw new Error('repeat marks missing');
    }
    expect(JSON.stringify(count.part.runs)).toContain('32');
    expect(count.rect.x).toBeLessThan(brace.rect.x);
    expect(brace.rect.y).toBe(attn.rect.y);
    expect(attn.rect.width).toBeLessThan(panel.rect.width);
  });

  test('a residual adds a plus above its children and a bypass the bottom child owns', () => {
    const value = placed(
      doc([
        residual({
          id: 'block',
          children: [
            operation({ id: 'top', role: 'norm', label: ['Norm'] }),
            operation({ id: 'bottom', role: 'ffn', label: ['FFN'] }),
          ],
        }),
        operation({ id: 'input', role: 'io', label: ['Tokens'] }),
      ]),
    );

    const block = container(value, 'block', 'residual');
    const plus = byId(value, 'block#plus');
    const top = byId(value, 'top');
    const bottom = byId(value, 'bottom');

    expect(plus.part).toEqual({ paint: 'operator', operator: 'add' });
    expect(plus.rect.y).toBe(block.rect.y);
    expect(plus.rect.y + plus.rect.height).toBeLessThanOrEqual(top.rect.y);
    expect(top.rect.y).toBeLessThan(bottom.rect.y);

    const bypass = wires(value, 'residual');
    expect(bypass).toHaveLength(1);
    const wire = bypass[0];
    expect(wire?.from).toBe('bottom');
    expect(wire?.to).toBe('block#plus');
    const points = wire?.points ?? [];
    expect(points[0]?.y).toBe(bottom.rect.y + bottom.rect.height);
    expect(Math.max(...points.map((point) => point.x))).toBeGreaterThan(
      block.rect.x + block.rect.width,
    );
  });

  test('a row places children side by side and feeds them from one bus', () => {
    const value = placed(
      doc([
        row({
          id: 'pair',
          children: [
            operation({ id: 'left', role: 'ffn', label: ['Left'] }),
            operation({ id: 'right', role: 'ffn', label: ['Right'] }),
          ],
        }),
        operation({ id: 'input', role: 'io', label: ['Tokens'] }),
      ]),
    );

    const left = byId(value, 'left');
    const right = byId(value, 'right');
    expect(left.rect.y).toBe(right.rect.y);
    expect(left.rect.x + left.rect.width).toBeLessThan(right.rect.x);
    expect(wires(value, 'bus')).toHaveLength(1);
    expect(wires(value, 'flow').filter((wire) => wire.from === 'pair')).toHaveLength(2);
  });

  test('a side operation sits left of its anchor with a horizontal connector', () => {
    const value = placed(
      doc([
        operation({
          id: 'attn',
          role: 'attention',
          label: ['Attention'],
          side: { id: 'rope', label: ['RoPE'] },
        }),
      ]),
    );

    const attentionNode = byId(value, 'attn');
    const side = byId(value, 'rope');
    expect(side.rect.x).toBeLessThan(attentionNode.rect.x);
    expect(side.rect.y + side.rect.height).toBeGreaterThan(attentionNode.rect.y);
    expect(side.rect.y).toBeLessThan(attentionNode.rect.y + attentionNode.rect.height);

    const sideWires = wires(value, 'side');
    expect(sideWires).toHaveLength(1);
    expect(sideWires[0]?.from).toBe('rope');
    expect(sideWires[0]?.to).toBe('attn');
    const end = sideWires[0]?.points.at(-1);
    expect(end?.x).toBe(attentionNode.rect.x);
  });
});

describe('details', () => {
  test('a detail sits in the right column and connects to its anchor', () => {
    const value = placed(
      doc([attention, ffn], {
        details: [
          detail({
            id: 'ffn-detail',
            anchor: 'ffn',
            title: ['Feed forward'],
            tone: 'accent',
            body: swiglu({
              input: ['x'],
              activation: ['SiLU activation'],
              gate: ['Gate'],
              output: ['Down projection'],
            }),
          }),
        ],
      }),
    );

    const panel = container(value, 'ffn-detail', 'detail');
    const attentionNode = byId(value, 'attn');
    expect(panel.rect.x).toBeGreaterThan(attentionNode.rect.x + attentionNode.rect.width);
    expect(panel.part).toEqual({ paint: 'panel', tone: 'accent', dashed: true });

    const detailWires = wires(value, 'detail');
    expect(detailWires).toHaveLength(1);
    expect(detailWires[0]?.from).toBe('ffn');
    expect(detailWires[0]?.to).toBe('ffn-detail');

    const body = value.nodes.filter((node) => node.key.includes('swiglu'));
    expect(body.length).toBeGreaterThanOrEqual(5);
    for (const node of body) {
      expect(inside(node.rect, panel.rect)).toBe(true);
    }

    const multiply = value.nodes.find((node) => node.key === 'ffn-detail#swiglu-multiply');
    expect(multiply?.part).toEqual({ paint: 'operator', operator: 'multiply' });
    expect(value.nodes.some((node) => node.key === 'ffn-detail#swiglu-activation')).toBe(true);
    expect(value.nodes.some((node) => node.key === 'ffn-detail#swiglu-gate')).toBe(true);
  });

  test('a MoE detail draws a router, two experts, badges, an ellipsis, and a sum', () => {
    const value = placed(
      doc([operation({ id: 'experts', role: 'moe', label: ['MoE'] })], {
        details: [
          detail({
            id: 'moe-detail',
            anchor: 'experts',
            tone: 'neutral',
            body: moe({
              router: ['Router'],
              shared: { label: ['Shared expert'], badge: 'shared' },
              routed: { label: ['Routed experts'], badge: 'x8' },
            }),
          }),
        ],
      }),
    );

    const panel = container(value, 'moe-detail', 'detail');
    const router = value.nodes.find((node) => node.key === 'moe-detail#moe-router');
    const shared = value.nodes.find((node) => node.key === 'moe-detail#moe-shared');
    const routed = value.nodes.find((node) => node.key === 'moe-detail#moe-routed');
    const sum = value.nodes.find((node) => node.key === 'moe-detail#moe-sum');
    const ellipsis = value.nodes.find((node) => node.key === 'moe-detail#moe-ellipsis');
    const badges = value.nodes.filter((node) => node.part.paint === 'badge');

    expect(router).toBeDefined();
    expect(shared).toBeDefined();
    expect(routed).toBeDefined();
    expect(ellipsis?.part.paint).toBe('ellipsis');
    expect(sum?.part).toEqual({ paint: 'operator', operator: 'add' });
    expect(badges.map((badge) => (badge.part.paint === 'badge' ? badge.part.text : ''))).toEqual([
      'shared',
      'x8',
    ]);

    if (router === undefined || shared === undefined || routed === undefined || sum === undefined) {
      throw new Error('moe parts missing');
    }
    expect(inside(router.rect, panel.rect)).toBe(true);
    expect(shared.rect.y).toBe(routed.rect.y);
    expect(shared.rect.x).toBeLessThan(routed.rect.x);
    expect(sum.rect.y).toBeLessThan(shared.rect.y);
    expect(router.rect.y).toBeGreaterThan(shared.rect.y);
    expect(sum.rect.x + sum.rect.width).toBeGreaterThan(shared.rect.x);
    expect(sum.rect.x).toBeLessThan(routed.rect.x + routed.rect.width);

    const routedBadge = badges[1];
    const sharedBadge = badges[0];
    expect(routedBadge).toBeDefined();
    expect(sharedBadge).toBeDefined();
    if (routedBadge === undefined || sharedBadge === undefined) throw new Error('badges missing');

    expect(intersects(sharedBadge.rect, shared.rect)).toBe(false);
    expect(intersects(routedBadge.rect, routed.rect)).toBe(false);
    expect(sharedBadge.rect.y).toBeGreaterThanOrEqual(shared.rect.y + shared.rect.height);
    expect(routedBadge.rect.y).toBeGreaterThanOrEqual(routed.rect.y + routed.rect.height);
    expect(routedBadge.rect.x + routedBadge.rect.width).toBe(routed.rect.x + routed.rect.width);
    expect(intersects(routedBadge.rect, router.rect)).toBe(false);
    expect(inside(routedBadge.rect, panel.rect)).toBe(true);
    expect(inside(sharedBadge.rect, panel.rect)).toBe(true);
  });

  test('a detail body stack is laid out like the main column', () => {
    const value = placed(
      doc([attention], {
        details: [
          detail({
            id: 'body-stack',
            anchor: 'attn',
            tone: 'neutral',
            body: stack({
              id: 'inner',
              tone: 'neutral',
              children: [operation({ id: 'inner-a', role: 'generic', label: ['Inner A'] })],
            }),
          }),
        ],
      }),
    );

    const panel = container(value, 'body-stack', 'detail');
    const inner = container(value, 'inner', 'stack');
    expect(inside(inner.rect, panel.rect)).toBe(true);
    expect(inside(byId(value, 'inner-a').rect, inner.rect)).toBe(true);
  });
});

describe('notes', () => {
  test('left, right, and footer notes land in their lanes and keep their leaders', () => {
    const value = placed(
      doc(
        [
          operation({ id: 'out', role: 'io', label: ['Logits'] }),
          operation({ id: 'attn', role: 'attention', label: ['Attention'] }),
          operation({ id: 'input', role: 'io', label: ['Tokens'] }),
        ],
        {
          details: [
            detail({
              id: 'ffn-detail',
              anchor: 'attn',
              tone: 'neutral',
              body: swiglu({
                input: ['x'],
                activation: ['SiLU'],
                gate: ['Gate'],
                output: ['Down'],
              }),
            }),
          ],
          notes: [
            note({ id: 'left-note', anchor: 'attn', place: 'left', text: [em('32'), ' heads'] }),
            note({ id: 'right-note', anchor: 'input', place: 'right', text: ['Embedding ', em('4096')] }),
            note({ id: 'footer-note', place: 'footer', text: ['Sample input text'] }),
          ],
        },
      ),
    );

    const left = byId(value, 'left-note');
    const right = byId(value, 'right-note');
    const footer = byId(value, 'footer-note');
    const attn = byId(value, 'attn');
    const input = byId(value, 'input');

    expect(left.rect.x).toBe(DEFAULT_METRICS.canvas.marginX);
    expect(right.rect.x).toBeGreaterThan(attn.rect.x + attn.rect.width);
    expect(footer.rect.y).toBeGreaterThan(input.rect.y + input.rect.height);
    expect(wires(value, 'note').map((wire) => wire.from).sort()).toEqual(['attn', 'input']);
    expect(right.rect.y).toBeGreaterThanOrEqual(0);
  });

  test('an unanchored note is placed in sequence without a leader', () => {
    const value = placed(
      doc([attention], { notes: [note({ id: 'plain', place: 'left', text: ['Plain'] })] }),
    );

    expect(byId(value, 'plain').rect.x).toBe(DEFAULT_METRICS.canvas.marginX);
    expect(wires(value, 'note')).toHaveLength(0);
  });

  test('a detail note sits in the detail column under the detail panel', () => {
    const value = placed(
      doc([attention], {
        details: [
          detail({
            id: 'moe-detail',
            anchor: 'attn',
            tone: 'neutral',
            body: moe({
              router: ['Router'],
              shared: { label: ['Shared'], badge: '1' },
              routed: { label: ['Routed'], badge: '256' },
            }),
          }),
        ],
        notes: [
          note({ id: 'savings', place: 'detail', text: ['Resource savings:'], bullets: [['One']] }),
        ],
      }),
    );

    const panel = container(value, 'moe-detail', 'detail');
    const savings = byId(value, 'savings');

    expect(savings.rect.x).toBe(panel.rect.x);
    expect(savings.rect.width).toBe(DEFAULT_METRICS.columns.detail);
    expect(savings.rect.y).toBeGreaterThan(panel.rect.y + panel.rect.height);
    expect(wires(value, 'note')).toHaveLength(0);
  });
});

describe('overrides', () => {
  test('a size override changes only its target and the wires follow it', () => {
    const base = placed(
      doc(
        [
          operation({ id: 'a', role: 'generic', label: ['A'] }),
          operation({ id: 'b', role: 'generic', label: ['B'] }),
        ],
        { overrides: { a: { kind: 'size', width: 300, height: 50 } } },
      ),
    );

    expect(byId(base, 'a').rect.width).toBe(300);
    expect(byId(base, 'a').rect.height).toBe(50);
    expect(byId(base, 'b').rect.width).toBe(DEFAULT_METRICS.columns.main);
    expect(byId(base, 'b').rect.height).toBe(DEFAULT_METRICS.node.operationHeight);

    const fed = base.wires.find((wire) => wire.to === 'a' && wire.kind === 'flow');
    expect(fed?.points.at(-1)?.y).toBe(byId(base, 'a').rect.y + 50);
  });

  test('a nudge moves its target and its subtree but no sibling', () => {
    const plain = placed(
      doc([
        stack({ id: 'group', tone: 'neutral', children: [attention] }),
        operation({ id: 'input', role: 'io', label: ['Tokens'] }),
      ]),
    );
    const nudged = placed(
      doc(
        [
          stack({ id: 'group', tone: 'neutral', children: [attention] }),
          operation({ id: 'input', role: 'io', label: ['Tokens'] }),
        ],
        { overrides: { group: { kind: 'nudge', dx: 16, dy: 24 } } },
      ),
    );

    expect(byId(nudged, 'group').rect.x).toBe(byId(plain, 'group').rect.x + 16);
    expect(byId(nudged, 'group').rect.y).toBe(byId(plain, 'group').rect.y + 24);
    expect(byId(nudged, 'attn').rect.x).toBe(byId(plain, 'attn').rect.x + 16);
    expect(byId(nudged, 'attn').rect.y).toBe(byId(plain, 'attn').rect.y + 24);
    expect(byId(nudged, 'input').rect).toEqual(byId(plain, 'input').rect);
  });

  test('overrides are applied in a stable order regardless of key order', () => {
    const first = layoutDiagram(
      doc(
        [
          operation({ id: 'a', role: 'generic', label: ['A'] }),
          operation({ id: 'b', role: 'generic', label: ['B'] }),
        ],
        {
          overrides: {
            a: { kind: 'nudge', dx: 4, dy: 0 },
            b: { kind: 'nudge', dx: 0, dy: 4 },
          },
        },
      ),
    );
    const second = layoutDiagram(
      doc(
        [
          operation({ id: 'a', role: 'generic', label: ['A'] }),
          operation({ id: 'b', role: 'generic', label: ['B'] }),
        ],
        {
          overrides: {
            b: { kind: 'nudge', dx: 0, dy: 4 },
            a: { kind: 'nudge', dx: 4, dy: 0 },
          },
        },
      ),
    );
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });
});

describe('repeat counts', () => {
  function countRect(times: number): { readonly width: number; readonly x: number } {
    const value = placed(
      doc([
        stack({ id: 'layers', tone: 'contrast', repeat: { times }, children: [attention] }),
      ]),
    );
    const count = byId(value, 'layers#count');
    return { width: count.rect.width, x: count.rect.x };
  }

  test('three-digit repeat counts fit their gutter and the brace follows the count', () => {
    for (const times of [100, 256]) {
      const value = placed(
        doc([stack({ id: 'layers', tone: 'contrast', repeat: { times }, children: [attention] })]),
      );
      const count = byId(value, 'layers#count');
      const brace = byId(value, 'layers#brace');

      expect(checkDiagram(doc([stack({ id: 'layers', tone: 'contrast', repeat: { times }, children: [attention] })]))).toEqual([]);
      expect(count.rect.width).toBeGreaterThanOrEqual(DEFAULT_METRICS.node.repeat);
      expect(brace.rect.x).toBe(count.rect.x + count.rect.width);
    }
  });

  test('a wider count grows the gutter instead of spilling', () => {
    expect(countRect(256).width).toBeGreaterThan(countRect(32).width);
    expect(countRect(32).width).toBe(DEFAULT_METRICS.node.repeat);
  });
});

describe('canvas width', () => {
  test('a width below the natural content width reports one root width diagnostic', () => {
    const plain = doc([operation({ id: 'a', role: 'generic', label: ['A'] })]);
    const narrow = doc([operation({ id: 'a', role: 'generic', label: ['A'] })], { width: 640 });
    const diagnostics = checkDiagram(narrow);
    const natural = layoutDiagram(plain).width;

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.code).toBe('layout.outside-canvas');
    expect(diagnostics[0]?.path).toBe('width');
    expect(diagnostics[0]?.message).toContain('640');
    expect(diagnostics[0]?.message).toContain(String(natural));
    expect(diagnostics.some((entry) => entry.path === 'main[0]')).toBe(false);
  });

  test('a width at or above the natural width is accepted', () => {
    const natural = layoutDiagram(doc([operation({ id: 'a', role: 'generic', label: ['A'] })])).width;
    const exact = doc([operation({ id: 'a', role: 'generic', label: ['A'] })], { width: natural });

    expect(checkDiagram(exact)).toEqual([]);
    expect(layoutDiagram(exact).width).toBe(natural);
  });

  test('an omitted width auto-sizes to at least the metrics minimum', () => {
    const auto = layoutDiagram(doc([operation({ id: 'a', role: 'generic', label: ['A'] })]));

    expect(auto.width).toBe(DEFAULT_METRICS.canvas.width);
  });
});

describe('detail column reservation', () => {
  test('a detail note reserves the detail column even without a detail panel', () => {
    const value = doc([attention], {
      notes: [note({ id: 'savings', place: 'detail', text: ['Resource savings:'] })],
    });
    const noteRect = byId(placed(value), 'savings').rect;

    expect(placed(value).width).toBeGreaterThanOrEqual(
      noteRect.x + noteRect.width + DEFAULT_METRICS.canvas.marginX,
    );
    expect(checkDiagram(value)).toEqual([]);
  });
});

describe('row side lanes', () => {
  test('two side operations in one row stack in the shared lane without overlap', () => {
    const value = doc(
      [
        row({
          id: 'pair',
          children: [
            operation({
              id: 'left',
              role: 'attention',
              label: ['Left'],
              side: { id: 'left-side', label: ['Left gate'] },
            }),
            operation({
              id: 'right',
              role: 'attention',
              label: ['Right'],
              side: { id: 'right-side', label: ['Right gate'] },
            }),
          ],
        }),
        operation({ id: 'input', role: 'io', label: ['Tokens'] }),
      ],
    );

    const placedValue = placed(value);
    const first = byId(placedValue, 'left-side').rect;
    const second = byId(placedValue, 'right-side').rect;
    const pair = container(placedValue, 'pair', 'row').rect;

    expect(checkDiagram(value)).toEqual([]);
    expect(intersects(first, second)).toBe(false);
    expect(first.x).toBe(second.x);
    expect(first.y + first.height).toBeLessThanOrEqual(second.y);
    expect(first.y).toBeGreaterThanOrEqual(pair.y);
    expect(first.y + first.height).toBeLessThanOrEqual(pair.y + pair.height);
    expect(second.y + second.height).toBeLessThanOrEqual(pair.y + pair.height);

    const sideWires = wires(placedValue, 'side');
    expect(sideWires.map((wire) => [wire.from, wire.to]).sort()).toEqual([
      ['left-side', 'left'],
      ['right-side', 'right'],
    ]);
    const intoLeft = sideWires.find((wire) => wire.from === 'left-side');
    expect(intoLeft?.points.at(-1)?.x).toBe(byId(placedValue, 'left').rect.x);
    expect(intoLeft?.points.at(-1)?.y).toBe(
      byId(placedValue, 'left').rect.y + Math.round(byId(placedValue, 'left').rect.height / 2),
    );
  });
});

describe('title lines', () => {
  const titleMetrics = DEFAULT_METRICS.type;

  test('a two-line title occupies two title lines and pushes the content down', () => {
    const one = placed(doc([attention], { title: ['One line'] }));
    const two = placed(doc([attention], { title: ['First', br(), 'Second'] }));

    expect(byId(one, 'doc#title').rect.height).toBe(titleMetrics.titleLine);
    expect(byId(two, 'doc#title').rect.height).toBe(titleMetrics.titleLine * 2);
    expect(byId(two, 'attn').rect.y - byId(one, 'attn').rect.y).toBe(titleMetrics.titleLine);
    expect(checkDiagram(doc([attention], { title: ['First', br(), 'Second'] }))).toEqual([]);
  });

  test('a note label that ends in br() does not measure a phantom line', () => {
    const trailing = placed(
      doc([attention], {
        notes: [note({ id: 'n', place: 'footer', text: ['One', br(), 'Two', br()] })],
      }),
    );
    const plain = placed(
      doc([attention], { notes: [note({ id: 'n', place: 'footer', text: ['One', br(), 'Two'] })] }),
    );

    expect(byId(trailing, 'n').rect.height).toBe(byId(plain, 'n').rect.height);
  });
});

describe('geometry diagnostics', () => {
  test('text that does not fit its node is reported with its document path', () => {
    const bad = doc([
      operation({
        id: 'wide',
        role: 'generic',
        label: ['A label that is far too long to fit inside one main column node, which is a thing an author can still get wrong even when the column is wide'],
      }),
    ]);

    const diagnostics = checkDiagram(bad);
    expect(diagnostics.some((entry) => entry.code === 'text.overflow')).toBe(true);
    const overflow = diagnostics.find((entry) => entry.code === 'text.overflow');
    expect(overflow?.path).toBe('main[0]');
  });

  test('a node pushed past the content width is reported at the root width', () => {
    const outside = doc([operation({ id: 'a', role: 'generic', label: ['A'] })], {
      width: 640,
      overrides: { a: { kind: 'nudge', dx: 400, dy: 0 } },
    });

    const diagnostics = checkDiagram(outside);
    const found = diagnostics.find((entry) => entry.code === 'layout.outside-canvas');
    expect(found?.path).toBe('width');
    expect(diagnostics.some((entry) => entry.path === 'main[0]')).toBe(false);
  });

  test('overlapping boxes are reported against the later document path', () => {
    const overlapping = doc(
      [
        operation({ id: 'a', role: 'generic', label: ['A'] }),
        operation({ id: 'b', role: 'generic', label: ['B'] }),
      ],
      { overrides: { a: { kind: 'size', width: 420, height: 400 } } },
    );

    const diagnostics = checkDiagram(overlapping);
    const found = diagnostics.find((entry) => entry.code === 'layout.overlap');
    expect(found?.path).toBe('main[1]');
    expect(found?.message).toContain('main[0]');
  });

  test('a clean document reports nothing', () => {
    expect(checkDiagram(doc([attention, ffn]))).toEqual([]);
  });
});

describe('determinism', () => {
  test('layout is identical across runs and across a JSON round trip', () => {
    const value = doc([
      stack({
        id: 'layers',
        tone: 'contrast',
        repeat: { times: 32 },
        children: [attention, ffn],
      }),
      operation({ id: 'input', role: 'io', label: ['Tokens', br(), 'and text'] }),
    ]);

    const first = layoutDiagram(value);
    const second = layoutDiagram(value);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(JSON.stringify(layoutDiagram(JSON.parse(JSON.stringify(value))))).toBe(
      JSON.stringify(first),
    );
  });

  test('every coordinate, size, and wire point is an integer', () => {
    const value = layoutDiagram(
      doc([attention, ffn], {
        details: [
          detail({
            id: 'd',
            anchor: 'ffn',
            tone: 'neutral',
            body: moe({
              router: ['Router'],
              shared: { label: ['Shared'], badge: 'x1' },
              routed: { label: ['Routed'], badge: 'x8' },
            }),
          }),
        ],
        notes: [note({ id: 'n', place: 'footer', text: ['Note'] })],
      }),
    );

    const numbers = [
      value.width,
      value.height,
      ...value.nodes.flatMap((node) => [
        node.rect.x,
        node.rect.y,
        node.rect.width,
        node.rect.height,
      ]),
      ...value.wires.flatMap((wire) => wire.points.flatMap((point) => [point.x, point.y])),
    ];
    for (const number of numbers) {
      expect(Number.isInteger(number)).toBe(true);
    }
  });
});
