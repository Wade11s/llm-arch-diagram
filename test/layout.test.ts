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
} from '../src/index.ts';
import type {
  DiagramDoc,
  NonEmpty,
  FlowNode,
  PlacedDiagram,
  PlacedNode,
  Rect,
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
    expect(upper.x + (upper.width >> 1)).toBe(lower.x + (lower.width >> 1));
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
    const centres = ['probe#title', 'only', 'probe#entrance'].map((key) => {
      const area = find(placed, key).rect;
      return area.x + (area.width >> 1);
    });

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
            repeat: { times: 32 },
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

  test('the repeat count and brace sit outside the panel on its lower left', () => {
    const value = doc([
      stack({
        id: 'inner',
        tier: 'repeat',
        repeat: { times: 61 },
        children: [operation({ id: 'b', role: 'norm', label: ['B'] })],
      }),
    ]);
    const placed = layoutDiagram(value);
    const panel = find(placed, 'inner').rect;
    const count = find(placed, 'inner#count');
    const brace = find(placed, 'inner#brace');

    expect(count.part.paint).toBe('text');
    expect(count.rect.x + count.rect.width).toBeLessThanOrEqual(panel.x + 12);
    expect(count.rect.y).toBeGreaterThan(panel.y);
    expect(JSON.stringify(count.part.paint === 'text' ? count.part.runs : [])).toContain('61');
    expect(brace.part.paint).toBe('brace');
    expect(brace.rect.x).toBeGreaterThanOrEqual(panel.x);
    expect(brace.rect.y + brace.rect.height).toBeLessThanOrEqual(panel.y + panel.height);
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
        repeat: { times: 2 },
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
        repeat: { times: 2 },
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
    expect(leader?.arrow).toBeUndefined();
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
              repeat: { times: 12 },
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
