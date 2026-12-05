import { expect, test } from 'bun:test';

import {
  checkPlaced,
  diagram,
  DiagramError,
  layoutDiagram,
  operation,
  stack,
} from '../src/index.ts';
import { EXAMPLES } from '../examples/build.ts';
import { llama3_8b } from '../examples/llama-3-8b.ts';

function errorOf(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to fail');
}

function oneOperation() {
  return diagram({
    id: 'contract',
    title: ['Contract'],
    palette: { title: '#0076ba', accent: '#0076ba', repeat: '#929292' },
    main: [operation({ id: 'input', role: 'io', label: ['Input'] })],
  });
}

test('placed geometry rejects a non-finite coordinate at the owning document path', () => {
  const placed = layoutDiagram(oneOperation());
  const invalid = {
    ...placed,
    nodes: placed.nodes.map((node) =>
      node.path === 'main[0]' ? { ...node, rect: { ...node.rect, x: Number.NaN } } : node,
    ),
  };

  expect(checkPlaced(invalid)).toContainEqual({
    code: 'geometry.invalid',
    path: 'main[0]',
    message: expect.stringContaining('x=NaN'),
  });
});

test('placed geometry rejects a non-positive visible size before reporting text overflow', () => {
  const placed = layoutDiagram(oneOperation());
  const invalid = {
    ...placed,
    nodes: placed.nodes.map((node) =>
      node.path === 'main[0]' ? { ...node, rect: { ...node.rect, width: 0 } } : node,
    ),
  };

  const diagnostics = checkPlaced(invalid);
  expect(diagnostics).toContainEqual({
    code: 'geometry.invalid',
    path: 'main[0]',
    message: expect.stringContaining('width must be positive'),
  });
  expect(diagnostics.some((entry) => entry.path === 'main[0]' && entry.code === 'text.overflow')).toBe(false);
});

test('placed geometry rejects a non-finite canvas extent at its canvas path', () => {
  const placed = layoutDiagram(oneOperation());
  expect(checkPlaced({ ...placed, width: Number.POSITIVE_INFINITY })).toContainEqual({
    code: 'geometry.invalid',
    path: 'canvas.width',
    message: expect.stringContaining('finite'),
  });
});

test('operation reports an invalid side id at side.id without duplicating the path', () => {
  const error = errorOf(() => operation({
    id: 'attention',
    role: 'attention',
    label: ['Attention'],
    side: { id: 'not valid', label: ['RoPE'] },
  }));
  expect(error).toBeInstanceOf(DiagramError);
  expect(error).toMatchObject({ code: 'id.invalid', path: 'side.id' });
});

test('stack constructors recursively reject an unknown child kind at its input path', () => {
  const input = {
    id: 'outer',
    tier: 'outer',
    children: [{ kind: 'unknown', id: 'child' }],
  } as unknown as Parameters<typeof stack>[0];
  const error = errorOf(() => stack(input));
  expect(error).toBeInstanceOf(DiagramError);
  expect(error).toMatchObject({ code: 'kind.invalid', path: 'children[0].kind' });
});

test('diagram rejects a forged main child at main[0].kind', () => {
  const input = {
    ...oneOperation(),
    main: [{ kind: 'unknown', id: 'child' }],
  } as unknown as Parameters<typeof diagram>[0];
  const error = errorOf(() => diagram(input));
  expect(error).toBeInstanceOf(DiagramError);
  expect(error).toMatchObject({ code: 'kind.invalid', path: 'main[0].kind' });
});

test('placed text rejects a measurement that no longer matches the rendered runs', () => {
  const placed = layoutDiagram(oneOperation());
  const invalid = {
    ...placed,
    nodes: placed.nodes.map((node) =>
      node.path === 'main[0]' && node.part.paint === 'box'
        ? { ...node, part: { ...node.part, runs: ['A changed and much longer input label'] } }
        : node,
    ),
  };

  expect(checkPlaced(invalid)).toContainEqual({
    code: 'text.measurement-stale',
    path: 'main[0]',
    message: expect.stringContaining('measurement'),
  });
});

test('box text carries the measured first-line baseline for its line box', () => {
  const placed = layoutDiagram(oneOperation());
  const node = placed.nodes.find((entry) => entry.path === 'main[0]');
  if (node?.part.paint !== 'box') throw new Error('missing operation box');
  const line = node.part.measurement?.lineBoxes?.[0];
  expect(line).toMatchObject({ top: 0, height: 32 });
  expect(line?.baseline).toBeCloseTo(27.824, 3);
});

test('every box and badge in the real examples carries its rendered text measurement', () => {
  for (const { doc } of EXAMPLES) {
    const placed = layoutDiagram(doc);
    for (const node of placed.nodes) {
      if (node.part.paint !== 'box' && node.part.paint !== 'badge') continue;
      expect('measurement' in node.part && node.part.measurement !== undefined).toBe(true);
    }
  }
});

test('every text block and note in the real examples carries measured lines', () => {
  for (const { doc } of EXAMPLES) {
    const placed = layoutDiagram(doc);
    for (const node of placed.nodes) {
      if (node.part.paint !== 'text' && node.part.paint !== 'note') continue;
      expect('measurement' in node.part && node.part.measurement !== undefined).toBe(true);
    }
  }
});

test('every operator carries measured text and an explicit visual center', () => {
  for (const { doc } of EXAMPLES) {
    const placed = layoutDiagram(doc);
    for (const node of placed.nodes) {
      if (node.part.paint !== 'operator') continue;
      expect('measurement' in node.part && node.part.measurement !== undefined).toBe(true);
      expect('visualCenter' in node.part).toBe(true);
      expect(Number.isFinite(node.part.visualCenter?.x)).toBe(true);
      expect(Number.isFinite(node.part.visualCenter?.y)).toBe(true);
    }
  }
});

test('non-finite paint bounds fail at the owning paint path', () => {
  const placed = layoutDiagram(oneOperation());
  const invalid = {
    ...placed,
    nodes: placed.nodes.map((node) =>
      node.path === 'main[0]'
        ? { ...node, paintRect: { ...node.paintRect!, x: Number.NaN } }
        : node,
    ),
  };
  expect(checkPlaced(invalid)).toContainEqual({
    code: 'geometry.invalid',
    path: 'main[0].paint',
    message: expect.stringContaining('not finite'),
  });
});

test('a corrupted operator visual center fails its compensation invariant', () => {
  const placed = layoutDiagram(llama3_8b);
  const invalid = {
    ...placed,
    nodes: placed.nodes.map((node) =>
      node.part.paint === 'operator' && node.part.visualCenter !== undefined
        ? { ...node, part: { ...node.part, visualCenter: { ...node.part.visualCenter, x: node.part.visualCenter.x + 1 } } }
        : node,
    ),
  };
  expect(checkPlaced(invalid)).toContainEqual({
    code: 'geometry.invalid',
    path: expect.stringContaining('.visualCenter'),
    message: expect.stringContaining('visual center'),
  });
});

test('centers and alignment anchors derive from current bounds after text growth', () => {
  const long = diagram({
    ...oneOperation(),
    main: [operation({ id: 'input', role: 'io', label: ['A much longer input label'] })],
  });
  for (const doc of [oneOperation(), long]) {
    for (const node of layoutDiagram(doc).nodes) {
      expect(node.anchors?.geometricCenter.x).toBe(node.rect.x + node.rect.width / 2);
      expect(node.anchors?.geometricCenter.y).toBe(node.rect.y + node.rect.height / 2);
      const paint = node.paintRect ?? node.rect;
      expect(node.anchors?.paintCenter.x).toBe(paint.x + paint.width / 2);
      expect(node.anchors?.paintCenter.y).toBe(paint.y + paint.height / 2);
    }
  }
});

test('a corrupted derived geometric anchor is rejected', () => {
  const placed = layoutDiagram(oneOperation());
  const invalid = {
    ...placed,
    nodes: placed.nodes.map((node) =>
      node.path === 'main[0]' && node.anchors !== undefined
        ? {
            ...node,
            anchors: {
              ...node.anchors,
              geometricCenter: { ...node.anchors.geometricCenter, x: node.anchors.geometricCenter.x + 1 },
            },
          }
        : node,
    ),
  };
  expect(checkPlaced(invalid)).toContainEqual({
    code: 'geometry.invalid',
    path: 'main[0].anchors.geometricCenter',
    message: expect.stringContaining('bounds'),
  });
});

test('base parts carry their own radius, dash, and stroke paint data', () => {
  for (const { doc } of EXAMPLES) {
    for (const node of layoutDiagram(doc).nodes) {
      if (node.part.paint === 'badge') expect(Number.isFinite(node.part.radius)).toBe(true);
      if (node.part.paint === 'panel' && node.part.dashed) expect(node.part.dash.length).toBeGreaterThan(0);
      if (node.part.paint === 'brace') expect(node.part.path.startsWith('M ')).toBe(true);
    }
  }
});

test('nested local bounds compose with their parent transform', () => {
  for (const { doc } of EXAMPLES) {
    for (const node of layoutDiagram(doc).nodes) {
      if (node.localRect === undefined || node.transform === undefined) continue;
      expect(node.localRect.x + node.transform.x).toBe(node.rect.x);
      expect(node.localRect.y + node.transform.y).toBe(node.rect.y);
      expect(node.localRect.width).toBe(node.rect.width);
      expect(node.localRect.height).toBe(node.rect.height);
    }
  }
});

test('a corrupted parent transform is rejected at the owning path', () => {
  const placed = layoutDiagram(oneOperation());
  const invalid = {
    ...placed,
    nodes: placed.nodes.map((node) =>
      node.path === 'main[0]' && node.transform !== undefined
        ? { ...node, transform: { ...node.transform, x: node.transform.x + 1 } }
        : node,
    ),
  };
  expect(checkPlaced(invalid)).toContainEqual({
    code: 'geometry.invalid',
    path: 'main[0].transform',
    message: expect.stringContaining('local bounds'),
  });
});

test('diagram rejects a forged direct note at its kind path', () => {
  const forged = {
    ...oneOperation(),
    notes: [{ kind: 'not-note', id: 'n', anchor: 'input', position: 'right', text: ['Note'] }],
  } as unknown as Parameters<typeof diagram>[0];
  const error = errorOf(() => diagram(forged));
  expect(error).toBeInstanceOf(DiagramError);
  expect(error).toMatchObject({ code: 'kind.invalid', path: 'notes[0].kind' });
});

test('a null constructor input is a DiagramError rather than a TypeError', () => {
  const error = errorOf(() => operation(null as unknown as Parameters<typeof operation>[0]));
  expect(error).toBeInstanceOf(DiagramError);
  expect(error).toMatchObject({ code: 'field.invalid', path: '' });
});

test('a document id cannot collide with a main node id', () => {
  const error = errorOf(() => diagram({
    id: 'same',
    title: ['Duplicate'],
    palette: { title: '#0076ba', accent: '#0076ba', repeat: '#929292' },
    main: [operation({ id: 'same', role: 'generic', label: ['Duplicate'] })],
  }));
  expect(error).toBeInstanceOf(DiagramError);
  expect(error).toMatchObject({ code: 'id.duplicate', path: 'main[0].id' });
});

test('every real connection has two resolved named ports', () => {
  for (const { doc } of EXAMPLES) {
    const placed = layoutDiagram(doc);
    expect(placed.diagnostics).toEqual([]);
    expect(placed.connections).toHaveLength(placed.wires.length);
    const ports = new Map(placed.ports.map((port) => [`${port.ref.owner}#${port.ref.name}`, port]));
    for (const connection of placed.connections) {
      expect(ports.has(`${connection.from.owner}#${connection.from.name}`)).toBe(true);
      expect(ports.has(`${connection.to.owner}#${connection.to.name}`)).toBe(true);
    }
  }
});
