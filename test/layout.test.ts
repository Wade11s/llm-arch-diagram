import { BRACE_OUTLINE } from '../src/brace-outline.ts';
import { flattenPath } from './brace-path.ts';
import { readFileSync } from 'node:fs';

import { describe, expect, test } from 'bun:test';

import {
  DEFAULT_METRICS,
  br,
  checkDiagram,
  checkPlaced,
  detail,
  diagram,
  em,
  layoutDiagram,
  moe,
  note,
  operation,
  parseDiagram,
  residual,
  stack,
  swiglu,
  widthOf,
} from '../src/index.ts';
import type {
  DiagramDoc,
  NonEmpty,
  FlowNode,
  PlacedDiagram,
  PlacedNode,
  Point,
  Rect,
  RichText,
} from '../src/index.ts';

const PALETTE = { title: '#0076ba', accent: '#ee220c', repeat: '#ff968d' };

function doc(main: NonEmpty<FlowNode>, extra: Partial<Parameters<typeof diagram>[0]> = {}): DiagramDoc {
  return diagram({
    id: 'probe',
    title: ['Probe'],
    palette: PALETTE,
    main,
    ...extra,
  });
}

function find(placed: PlacedDiagram, key: string): PlacedNode {
  const node = placed.nodes.find((entry) => entry.key === key);
  if (node === undefined) throw new Error(`missing ${key}`);
  return node;
}

function portPoint(placed: PlacedDiagram, key: string, name: string): Point {
  const port = placed.ports?.find((entry) => entry.ref.owner === key && entry.ref.name === name);
  if (port === undefined) throw new Error(`missing port ${key}#${name}`);
  return port.point;
}

function inside(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

describe('simple main column', () => {
  test('document order runs top to bottom on the one main axis and flow arrows point up', () => {
    const value = doc([
      operation({ id: 'upper', role: 'norm', label: ['Upper'] }),
      operation({ id: 'lower', role: 'norm', label: ['Lower'] }),
    ]);
    const placed = layoutDiagram(value);
    const upper = find(placed, 'upper').rect;
    const lower = find(placed, 'lower').rect;

    expect(upper.y).toBeLessThan(lower.y);
    expect(portPoint(placed, 'upper', 'flow.out').x).toBe(portPoint(placed, 'lower', 'flow.out').x);
    const flows = placed.wires.filter((wire) => wire.kind === 'flow');
    expect(flows.map((wire) => [wire.from, wire.to])).toEqual([['lower', 'upper'], ['upper', 'probe#output']]);
    expect(flows[0]?.points[0]?.y).toBe(lower.y);
    expect(flows[0]?.points[1]?.y).toBe(upper.y + upper.height);
  });

  test('a title, the main flow, and the entrance share the axis', () => {
    const value = doc([operation({ id: 'only', role: 'generic', label: ['Only'] })], {
      entrance: ['Sample input text'],
    });
    const placed = layoutDiagram(value);
    const centres = ['probe#title', 'only', 'probe#entrance'].map(
      (key) => find(placed, key).anchors?.alignmentCenter.x,
    );

    expect(centres.every((value) => value !== undefined && Number.isFinite(value))).toBe(true);
    expect(new Set(centres).size).toBe(1);
    expect(find(placed, 'probe#entrance').rect.y).toBeGreaterThan(find(placed, 'only').rect.y);
  });

  test('nodes keep the natural width of their own role and text', () => {
    const value = doc([
      operation({ id: 'short', role: 'norm', label: ['A'] }),
      operation({ id: 'long', role: 'norm', label: ['A much longer norm label'] }),
      operation({ id: 'embed', role: 'embedding', label: ['Token embedding layer'] }),
    ]);
    const placed = layoutDiagram(value);
    const width = (key: string): number => find(placed, key).rect.width;

    expect(width('long')).toBeGreaterThan(width('short'));
    expect(width('embed')).toBeGreaterThan(width('short'));
    expect(find(placed, 'short').part.paint).toBe('box');
  });

  test('ordinary multiline boxes reserve the same pitch they render', () => {
    const one = layoutDiagram(doc([operation({ id: 'a', role: 'generic', label: ['Mixture'] })]));
    const two = layoutDiagram(doc([
      operation({ id: 'a', role: 'generic', label: ['Mixture', br(), 'of experts'] }),
    ]));
    const single = find(one, 'a').rect;
    const multi = find(two, 'a');
    if (multi.part.paint !== 'box') throw new Error('box expected');

    expect(multi.rect.height - single.height).toBe(multi.part.fontSize);
    expect(multi.part.lineHeight).toBe(multi.part.fontSize);
    expect(checkPlaced(two)).toEqual([]);
  });

  test('attention grows with its lines and takes the dark fill', () => {
    const one = layoutDiagram(
      doc([operation({ id: 'attn', role: 'attention', label: ['Attention'] })]),
    );
    const two = layoutDiagram(
      doc([
        operation({
          id: 'attn',
          role: 'attention',
          label: ['Masked ', em('grouped-query'), br(), 'attention'],
        }),
      ]),
    );

    expect(find(two, 'attn').rect.height).toBeGreaterThan(find(one, 'attn').rect.height);
    const part = find(two, 'attn').part;
    if (part.paint !== 'box') throw new Error('box expected');
    expect(part.tone).toBe('dark');
  });

  test('attention emphasis inherits the regular weight during measurement', () => {
    const emphasized = layoutDiagram(doc([
      operation({
        id: 'attn',
        role: 'attention',
        label: ['Masked ', em('grouped-query'), br(), 'attention'],
        side: { id: 'rope', label: ['RoPE'] },
      }),
    ]));
    const plain = layoutDiagram(doc([
      operation({
        id: 'attn',
        role: 'attention',
        label: ['Masked grouped-query', br(), 'attention'],
        side: { id: 'rope', label: ['RoPE'] },
      }),
    ]));

    expect(find(emphasized, 'attn').rect.width).toBe(find(plain, 'attn').rect.width);
    const side = emphasized.wires.find((wire) => wire.kind === 'side');
    const [from, to] = side?.points ?? [];
    expect((to?.x ?? 0) - (from?.x ?? 0)).toBe(DEFAULT_METRICS.gaps.side);
  });
});

describe('containers', () => {
  test('a nested stack paints two panels that hug their children', () => {
    const value = doc([
      stack({
        id: 'outer',
        tier: 'outer',
        children: [
          operation({ id: 'a', role: 'norm', label: ['A'] }),
          stack({
            id: 'inner',
            tier: 'repeat',
            repeat: { brace: true, label: [em('32'), ' ×'] },
            children: [operation({ id: 'b', role: 'norm', label: ['B'] })],
          }),
        ],
      }),
    ]);
    const placed = layoutDiagram(value);
    const outer = find(placed, 'outer');
    const inner = find(placed, 'inner');

    expect(outer.part.paint).toBe('panel');
    expect(inner.part.paint).toBe('panel');
    expect(inside(outer.rect, inner.rect)).toBe(true);
    expect(inside(inner.rect, find(placed, 'b').rect)).toBe(true);
    expect(checkDiagram(value)).toEqual([]);
  });

  test('the repeat brace sits on the panel corner and the count ends at its cusp', () => {
    const value = doc([
      stack({
        id: 'inner',
        tier: 'repeat',
        repeat: { brace: true, label: [em('61'), ' ×'] },
        children: [operation({ id: 'b', role: 'norm', label: ['B'] })],
      }),
    ]);
    const placed = layoutDiagram(value);
    const panel = find(placed, 'inner').rect;
    const count = find(placed, 'inner#count');
    const brace = find(placed, 'inner#brace');

    expect(count.part.paint).toBe('text');
    expect(JSON.stringify(count.part.paint === 'text' ? count.part.runs : [])).toContain('61');
    expect(brace.part.paint).toBe('brace');
    expect(brace.rect.x).toBe(panel.x - 30.5);
    expect(brace.rect.y).toBe(panel.y + panel.height - 74.8);
    expect(brace.rect.width).toBe(74.8);
    expect(brace.rect.height).toBe(102.3);
    expect(brace.rect.y + brace.rect.height).toBe(panel.y + panel.height + 27.5);
    expect(count.rect.x + count.rect.width - 12).toBeCloseTo(brace.rect.x + 5.3, 5);
    expect(count.rect.y + count.rect.height).toBe(panel.y + panel.height + 37);
    expect(inside(panel, brace.rect)).toBe(false);

    const ink = flattenPath(BRACE_OUTLINE.path).map(([x, y]) => ({
      x: brace.rect.x + (x / BRACE_OUTLINE.units.width) * brace.rect.width,
      y: brace.rect.y + (y / BRACE_OUTLINE.units.height) * brace.rect.height,
    }));
    const paint = count.paintRect ?? count.rect;
    const beside = ink.filter((point) => point.y >= paint.y && point.y <= paint.y + paint.height);
    expect(Math.min(...beside.map((point) => point.x))).toBeGreaterThan(paint.x + paint.width);

    const widened = {
      ...placed,
      nodes: placed.nodes.map((node) => {
        if (node.key !== count.key) return node;
        const rect = { ...node.rect, width: node.rect.width + 80 };
        const paint = node.paintRect === undefined ? rect : { ...node.paintRect, width: node.paintRect.width + 80 };
        const local = node.localRect === undefined ? undefined : { ...node.localRect, width: node.localRect.width + 80 };
        const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        return {
          ...node,
          rect,
          ...(paint === rect ? {} : { paintRect: paint }),
          ...(local === undefined ? {} : { localRect: local }),
          ...(node.anchors === undefined ? {} : {
            anchors: {
              ...node.anchors,
              geometricCenter: center,
              alignmentCenter: { x: Math.floor(center.x), y: Math.floor(center.y) },
              paintCenter: { x: paint.x + paint.width / 2, y: paint.y + paint.height / 2 },
              left: rect.x,
              right: rect.x + rect.width,
              centerX: center.x,
              centerY: center.y,
            },
          }),
        };
      }),
    };
    expect(checkPlaced(widened)).toContainEqual(expect.objectContaining({ code: 'layout.overlap', path: brace.path }));
  });

  test('a brace without a label and a label without a brace each draw only their own decoration', () => {
    const braceOnly = layoutDiagram(doc([
      stack({
        id: 'inner',
        tier: 'repeat',
        repeat: { brace: true },
        children: [operation({ id: 'b', role: 'norm', label: ['B'] })],
      }),
    ]));
    expect(find(braceOnly, 'inner#brace').part.paint).toBe('brace');
    expect(braceOnly.nodes.some((node) => node.key === 'inner#count')).toBe(false);
    expect(checkDiagram(doc([
      stack({
        id: 'inner',
        tier: 'repeat',
        repeat: { brace: true },
        children: [operation({ id: 'b', role: 'norm', label: ['B'] })],
      }),
    ]))).toEqual([]);

    const labelOnly = layoutDiagram(doc([
      stack({
        id: 'inner',
        tier: 'repeat',
        repeat: { label: ['40 ×'] },
        children: [operation({ id: 'b', role: 'norm', label: ['B'] })],
      }),
    ]));
    expect(find(labelOnly, 'inner#count').part.paint).toBe('text');
    expect(labelOnly.nodes.some((node) => node.key === 'inner#brace')).toBe(false);
    expect(checkDiagram(doc([
      stack({
        id: 'inner',
        tier: 'repeat',
        repeat: { label: ['40 ×'] },
        children: [operation({ id: 'b', role: 'norm', label: ['B'] })],
      }),
    ]))).toEqual([]);
  });

  test('a side input hangs left of its operation on a horizontal connector', () => {
    const value = doc([
      operation({
        id: 'attn',
        role: 'attention',
        label: ['Attention'],
        side: { id: 'rope', label: ['RoPE'] },
      }),
    ]);
    const placed = layoutDiagram(value);
    const attn = find(placed, 'attn').rect;
    const rope = find(placed, 'rope').rect;
    const wire = placed.wires.find((entry) => entry.kind === 'side');

    expect(rope.x + rope.width).toBeLessThan(attn.x);
    expect(rope.y).toBeLessThan(attn.y + attn.height);
    expect(rope.y + rope.height).toBeGreaterThan(attn.y);
    expect(wire?.from).toBe('rope');
    expect(wire?.to).toBe('attn');
    expect(new Set((wire?.points ?? []).map((entry) => entry.y)).size).toBe(1);
  });
});

describe('residuals', () => {
  test('a residual adds above its children and bypasses through the right lane', () => {
    const value = doc([
      stack({
        id: 'blocks',
        tier: 'repeat',
        repeat: { brace: true, label: [em('2'), ' ×'] },
        children: [
          residual({
            id: 'res',
            children: [
              operation({ id: 'upper', role: 'ffn', label: ['Feed forward'] }),
              operation({ id: 'lower', role: 'norm', label: ['RMSNorm 2'] }),
            ],
          }),
        ],
      }),
    ]);
    const placed = layoutDiagram(value);
    const sum = find(placed, 'res#plus').rect;
    const upper = find(placed, 'upper').rect;
    const panel = find(placed, 'blocks').rect;
    const bypass = placed.wires.filter((wire) => wire.kind === 'residual');

    expect(sum.y).toBeLessThan(upper.y);
    expect(bypass).toHaveLength(1);
    const points = bypass[0]?.points ?? [];
    expect(points).toHaveLength(4);
    expect(points[0]?.y).toBe(points[1]?.y);
    expect(points[1]?.x).toBe(points[2]?.x);
    expect(points[2]?.y).toBe(points[3]?.y);
    expect(points[3]?.x).toBe(sum.x + sum.width);
    expect(points[1]?.x).toBeGreaterThan(panel.x + panel.width / 2);
    expect(points[1]?.x).toBeLessThan(panel.x + panel.width);
    expect(checkDiagram(value)).toEqual([]);
  });

  test('the branch leaves the connector below the residual, not the child bottom', () => {
    const value = doc([
      stack({
        id: 'blocks',
        tier: 'repeat',
        repeat: { brace: true, label: [em('2'), ' ×'] },
        children: [
          residual({
            id: 'res',
            children: [
              operation({ id: 'upper', role: 'ffn', label: ['Feed forward'] }),
              operation({ id: 'lower', role: 'norm', label: ['RMSNorm 2'] }),
            ],
          }),
          operation({ id: 'next', role: 'norm', label: ['Next'] }),
        ],
      }),
    ]);
    const placed = layoutDiagram(value);
    const tap = placed.wires.find((wire) => wire.kind === 'residual')?.points[0];
    const lower = find(placed, 'lower').rect;
    const nextNode = find(placed, 'next').rect;

    expect(tap?.y).toBeGreaterThan(lower.y + lower.height);
    expect(tap?.y).toBeLessThan(nextNode.y);
  });
});

describe('details', () => {
  function sample(): DiagramDoc {
    return doc(
      [
        operation({ id: 'ffn', role: 'ffn', label: ['Feed forward'] }),
        operation({ id: 'moe', role: 'moe', label: ['MoE'] }),
      ],
      {
        details: [
          detail({
            id: 'swiglu-detail',
            anchor: 'ffn',
            title: ['Feed forward (SwiGLU) module'],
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
            anchor: 'moe',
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
      },
    );
  }

  test('panels enter the right band in declaration order and stay in the canvas', () => {
    const placed = layoutDiagram(sample());
    const first = find(placed, 'swiglu-detail').rect;
    const second = find(placed, 'moe-detail').rect;

    expect(first.y).toBeLessThan(second.y);
    expect(first.x + first.width).toBe(placed.width - DEFAULT_METRICS.canvas.right);
    expect(second.x + second.width).toBe(placed.width - DEFAULT_METRICS.canvas.right);
    expect(first.x).toBeGreaterThan(second.x);
    expect(checkDiagram(sample())).toEqual([]);
  });

  test('a SwiGLU body draws its left column, its gate, and the multiply join', () => {
    const placed = layoutDiagram(sample());
    const input = find(placed, 'swiglu-input').rect;
    const activation = find(placed, 'swiglu-activation').rect;
    const output = find(placed, 'swiglu-output').rect;
    const gate = find(placed, 'swiglu-gate').rect;
    const multiply = find(placed, 'swiglu#multiply').rect;

    expect(input.y).toBeGreaterThan(activation.y);
    expect(activation.y).toBeGreaterThan(output.y);
    expect(gate.x).toBeGreaterThan(activation.x + activation.width);
    expect(gate.y).toBe(activation.y);
    expect(multiply.x).toBeGreaterThan(activation.x);
    expect(gate.y).toBeGreaterThan(multiply.y + multiply.height);

    const wires = placed.wires.filter(
      (wire) => wire.from === 'swiglu-gate' || wire.from === 'swiglu#multiply',
    );
    expect(wires).toHaveLength(2);
    for (const wire of wires) expect(wire.arrow).toBe(false);
  });

  test('a MoE body fans out from the router and back into one plus', () => {
    const placed = layoutDiagram(sample());
    const shared = find(placed, 'shared-expert').rect;
    const routed = find(placed, 'routed-expert').rect;
    const sum = find(placed, 'moe-body#sum').rect;
    const fan = placed.wires.filter((wire) => wire.from === 'moe-router');
    const join = placed.wires.filter((wire) => wire.to === 'moe-body#sum' && wire.from !== 'moe-body');

    expect(sum.y).toBeLessThan(shared.y);
    expect(shared.y).toBe(routed.y);
    expect(fan).toHaveLength(2);
    expect(join).toHaveLength(2);
    for (const wire of fan) {
      const first = wire.points[0];
      const last = wire.points[1];
      expect(first?.x).not.toBe(last?.x);
    }
    expect(find(placed, 'shared-expert#badge').part.paint).toBe('badge');
    expect(find(placed, 'moe-body#ellipsis').part.paint).toBe('ellipsis');
  });

  test('badges preserve reference sizes and grow for longer counts', () => {
    const placed = layoutDiagram(sample());
    const shared = find(placed, 'shared-expert').rect;
    const routed = find(placed, 'routed-expert').rect;
    const sharedBadge = find(placed, 'shared-expert#badge').rect;
    const routedBadge = find(placed, 'routed-expert#badge').rect;

    expect(sharedBadge.width).toBe(DEFAULT_METRICS.node.badgeWidth);
    expect(routedBadge.width).toBe(DEFAULT_METRICS.node.badgeWidth);
    expect(shared.x + shared.width - (sharedBadge.x + sharedBadge.width)).toBe(0);
    const slot = widthOf('256', DEFAULT_METRICS.type.badge, 700) + 14;
    expect(routedBadge.x).toBe(routed.x + routed.width - slot);
    expect(routed.x + routed.width - (routedBadge.x + routedBadge.width)).toBe(
      slot - DEFAULT_METRICS.node.badgeWidth,
    );
    expect(checkDiagram(sample())).toEqual([]);

    const raw = JSON.parse(JSON.stringify(sample()));
    raw.details[1].body.routed.badge = '1024';
    const longer = parseDiagram(raw);
    const longerPlaced = layoutDiagram(longer);
    expect(find(longerPlaced, 'routed-expert#badge').rect.width).toBeGreaterThan(
      DEFAULT_METRICS.node.badgeWidth,
    );
    expect(checkDiagram(longer)).toEqual([]);

    const scaledMetrics = {
      ...DEFAULT_METRICS,
      type: { ...DEFAULT_METRICS.type, badge: 34 },
    };
    const scaled = layoutDiagram(sample(), scaledMetrics);
    expect(find(scaled, 'routed-expert#badge').rect.width).toBeGreaterThan(
      DEFAULT_METRICS.node.badgeWidth,
    );
    expect(checkPlaced(scaled, scaledMetrics)).toEqual([]);
  });

  test('the ellipsis box preserves the declared dot gap', () => {
    const placed = layoutDiagram(sample());
    const node = find(placed, 'moe-body#ellipsis');
    if (node.part.paint !== 'ellipsis') throw new Error('ellipsis expected');

    expect(node.rect.width).toBe(3 * node.part.dot + 2 * node.part.gap);
    expect(node.rect.height).toBe(node.part.dot);
  });

  test('a detail may anchor a named part inside another detail', () => {
    const value = doc([operation({ id: 'moe', role: 'moe', label: ['MoE'] })], {
      details: [
        detail({
          id: 'swiglu-detail',
          anchor: 'shared-expert',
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
          anchor: 'moe',
          tone: 'accent',
          body: moe({
            id: 'moe-body',
            router: { id: 'moe-router', label: ['Router'] },
            shared: { id: 'shared-expert', label: ['Feed forward'], badge: '1' },
            routed: { id: 'routed-expert', label: ['Feed forward'], badge: '256' },
          }),
        }),
      ],
    });
    const placed = layoutDiagram(value);
    const leader = placed.wires.find(
      (wire) => wire.kind === 'detail' && wire.from === 'shared-expert',
    );

    expect(leader).toBeDefined();
    expect(leader?.to).toBe('swiglu-detail');
    expect(checkDiagram(value)).toEqual([]);
  });

  test('a direct detail leader routes around a crossing above-right note', () => {
    const value = doc([
      operation({ id: 'moe', role: 'moe', label: ['MoE'] }),
      operation({ id: 'attention', role: 'attention', label: ['Multi-head latent attention'] }),
    ], {
      details: [detail({
        id: 'moe-detail',
        anchor: 'moe',
        tone: 'accent',
        body: moe({
          id: 'moe-body',
          router: { id: 'moe-router', label: ['Router'] },
          shared: { id: 'shared-expert', label: ['Feed forward'], badge: '1' },
          routed: { id: 'routed-expert', label: ['Feed forward'], badge: '16' },
        }),
      })],
      notes: [note({
        id: 'heads',
        anchor: 'attention',
        position: 'above-right',
        align: 'end',
        text: [em('8'), ' heads'],
      })],
    });

    expect(checkDiagram(value)).toEqual([]);
    const leader = layoutDiagram(value).wires.find(
      (wire) => wire.kind === 'detail' && wire.from === 'moe',
    );
    expect(leader && leader.points.length).toBeGreaterThan(2);
  });

  test('the complete MoE chain detours around the note without moving its anchor', () => {
    const value = parseDiagram(JSON.parse(readFileSync(
      new URL('./fixtures/moe-note-routing.json', import.meta.url),
      'utf8',
    )));

    expect(checkDiagram(value)).toEqual([]);
    const placed = layoutDiagram(value);
    const leader = placed.wires.find(
      (wire) => wire.kind === 'detail' && wire.from === 'moe',
    );
    expect(leader && leader.points.length).toBeGreaterThan(2);
    expect(find(placed, 'heads').rect).toEqual(find(layoutDiagram(value), 'heads').rect);
    expect(value.notes.find((entry) => entry.id === 'heads')).toMatchObject({
      anchor: 'attention',
      position: 'above-right',
      align: 'end',
    });
  });
});

describe('notes', () => {
  test('a note keeps its own text size, hangs off its anchor, and carries no arrow', () => {
    const value = doc([operation({ id: 'a', role: 'norm', label: ['A'] })], {
      notes: [note({ id: 'heads', anchor: 'a', position: 'right', text: [em('32'), ' heads'] })],
    });
    const placed = layoutDiagram(value);
    const anchor = find(placed, 'a').rect;
    const heads = find(placed, 'heads').rect;
    const leader = placed.wires.find((wire) => wire.kind === 'note');

    expect(heads.x).toBeGreaterThan(anchor.x);
    expect(heads.y).toBeGreaterThanOrEqual(anchor.y + anchor.height);
    expect(leader?.points).toHaveLength(2);
  });

  test('a bullet list lands under its detail panel and wraps to one column', () => {
    const value = doc([operation({ id: 'a', role: 'norm', label: ['A'] })], {
      details: [
        detail({
          id: 'd',
          anchor: 'a',
          tone: 'neutral',
          body: swiglu({
            id: 'g',
            input: { id: 'gi', label: ['In'] },
            activation: { id: 'ga', label: ['SiLU'] },
            gate: { id: 'gg', label: ['Gate'] },
            output: { id: 'go', label: ['Out'] },
          }),
        }),
      ],
      notes: [
        note({
          id: 'list',
          anchor: 'd',
          position: 'below',
          align: 'end',
          text: ['Resource savings:'],
          bullets: [
            ['Model size is ', em('671B')],
            ['but only ', em('1 (shared) + 8 experts'), ' active per token'],
            ['only ', em('37B'), ' parameters are active per inference step'],
          ],
        }),
      ],
    });
    const placed = layoutDiagram(value);
    const panel = find(placed, 'd').rect;
    const list = find(placed, 'list');

    expect(list.rect.y).toBeGreaterThan(panel.y + panel.height);
    expect(list.rect.x + list.rect.width).toBe(panel.x + panel.width);
    if (list.part.paint !== 'note') throw new Error('note expected');
    expect(list.part.bullets.length).toBeGreaterThan(0);
    expect(list.rect.width).toBeLessThanOrEqual(600);
    expect(checkDiagram(value)).toEqual([]);
  });

  test('bullet emphasis uses the regular bullet weight for wrapping', () => {
    const measure = (bullet: RichText) => {
      const value = doc([operation({ id: 'a', role: 'norm', label: ['A'] })], {
        notes: [note({ id: 'list', anchor: 'a', position: 'right', bullets: [bullet] })],
      });
      return find(layoutDiagram(value), 'list').rect.width;
    };

    expect(measure(['but only ', em('1 (shared) + 8 experts'), ' active'])).toBe(
      measure(['but only 1 (shared) + 8 experts active']),
    );
  });

  test('two notes with the same request do not overlap', () => {
    const value = doc([operation({ id: 'a', role: 'norm', label: ['A'] })], {
      notes: [
        note({ id: 'one', anchor: 'a', position: 'right', text: ['First note'] }),
        note({ id: 'two', anchor: 'a', position: 'right', text: ['Second note'] }),
      ],
    });
    const placed = layoutDiagram(value);
    const one = find(placed, 'one').rect;
    const two = find(placed, 'two').rect;

    const apart =
      two.y >= one.y + one.height ||
      one.y >= two.y + two.height ||
      two.x >= one.x + one.width ||
      one.x >= two.x + two.width;
    expect(apart).toBe(true);
    expect(checkDiagram(value)).toEqual([]);
  });
});

describe('geometry diagnostics', () => {
  function placedWith(nodes: readonly PlacedNode[]): PlacedDiagram {
    return { width: 2000, height: 1000, nodes, wires: [] };
  }

  function boxAt(key: string, x: number, y: number, width: number, height: number): PlacedNode {
    return {
      key,
      id: key as PlacedNode['id'],
      path: key,
      kind: 'operation',
      rect: { x, y, width, height },
      part: {
        paint: 'box',
        tone: 'plain',
        align: 'center',
        runs: ['Box'],
        fontSize: 34,
        weight: 400,
        lineHeight: 34,
        inset: 24,
        radius: 30,
      },
    };
  }

  test('overlapping boxes are reported against the later path', () => {
    const found = checkPlaced(placedWith([boxAt('a', 100, 100, 200, 80), boxAt('b', 150, 120, 200, 80)]));

    expect(found.map((entry) => entry.code)).toEqual(['layout.overlap']);
    expect(found[0]?.path).toBe('b');
  });

  test('a container and its own children never count as an overlap', () => {
    const parent: PlacedNode = {
      ...boxAt('panel', 100, 100, 400, 400),
      path: 'main[0]',
      kind: 'stack',
      part: {
        paint: 'panel',
        fill: 'outer',
        stroke: 'ink',
        dashed: false,
        radius: 50,
        width: 5,
      },
    };
    const child = { ...boxAt('child', 150, 150, 200, 80), path: 'main[0].children[0]' };
    const attached = {
      ...boxAt('child#badge', 300, 200, 54, 52),
      path: 'main[0].children[0].badge',
      kind: 'decoration' as const,
      part: {
        paint: 'badge' as const,
        text: '1',
        tone: 'ink' as const,
        fontSize: 31,
        weight: 700 as const,
        radius: DEFAULT_METRICS.panel.radius.badge,
      },
    };

    expect(checkPlaced(placedWith([parent, child, attached]))).toEqual([]);
  });

  test('a node beyond the canvas is reported with its path', () => {
    const found = checkPlaced(placedWith([boxAt('a', 1900, 100, 300, 80)]));

    expect(found.map((entry) => entry.code)).toEqual(['layout.outside-canvas']);
    expect(found[0]?.path).toBe('a');
  });

  test('text that does not fit its box is reported as an overflow', () => {
    const node: PlacedNode = {
      ...boxAt('wide', 100, 100, 200, 80),
      part: {
        paint: 'box',
        tone: 'plain',
        align: 'center',
        runs: ['A label much wider than the box that holds it'],
        fontSize: 34,
        weight: 400,
        lineHeight: 34,
        inset: 10,
        radius: 30,
      },
    };
    const found = checkPlaced(placedWith([node]));

    expect(found.map((entry) => entry.code)).toEqual(['text.overflow']);
    expect(found[0]?.path).toBe('wide');
  });

  test('a real document reports nothing and a wide one leaves the canvas', () => {
    const ok = doc([operation({ id: 'a', role: 'norm', label: ['A'] })]);
    expect(checkDiagram(ok)).toEqual([]);

    const huge = doc([
      operation({
        id: 'huge',
        role: 'generic',
        label: ['A label that is far too long to fit inside one main column node, which an author can still get wrong, and longer still so that the natural width passes the canvas edge entirely'],
      }),
    ]);
    expect(checkDiagram(huge).some((entry) => entry.code === 'layout.outside-canvas')).toBe(true);
  });
});

describe('determinism', () => {
  test('layout is identical across runs and across a JSON round trip', () => {
    const value = doc(
      [
        stack({
          id: 'decoder',
          tier: 'outer',
          children: [
            operation({ id: 'a', role: 'norm', label: ['A'] }),
            stack({
              id: 'blocks',
              tier: 'repeat',
              repeat: { brace: true, label: [em('12'), ' ×'] },
              children: [
                residual({
                  id: 'res',
                  children: [
                    operation({ id: 'upper', role: 'ffn', label: ['Upper'] }),
                    operation({ id: 'lower', role: 'norm', label: ['Lower'] }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
      { notes: [note({ id: 'n', anchor: 'upper', position: 'right', text: ['Note'] })] },
    );

    const first = JSON.stringify(layoutDiagram(value));
    const second = JSON.stringify(layoutDiagram(value));
    const roundTripped = JSON.stringify(layoutDiagram(parseDiagram(JSON.parse(JSON.stringify(value)))));

    expect(second).toBe(first);
    expect(roundTripped).toBe(first);
  });

  test('every coordinate, size, and wire point is an integer', () => {
    const placed = layoutDiagram(
      doc(
        [
          stack({
            id: 'decoder',
            tier: 'outer',
            children: [
              operation({
                id: 'attn',
                role: 'attention',
                label: ['Masked ', em('grouped-query'), br(), 'attention'],
                side: { id: 'rope', label: ['RoPE'] },
              }),
            ],
          }),
        ],
        { entrance: ['Sample input text'] },
      ),
    );

    for (const node of placed.nodes) {
      for (const value of [node.rect.x, node.rect.y, node.rect.width, node.rect.height]) {
        expect(Number.isInteger(value)).toBe(true);
      }
    }
    for (const wire of placed.wires) {
      for (const entry of wire.points) {
        expect(Number.isInteger(entry.x)).toBe(true);
        expect(Number.isInteger(entry.y)).toBe(true);
      }
    }
  });
});
