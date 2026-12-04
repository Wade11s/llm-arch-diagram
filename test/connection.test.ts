import { expect, test } from 'bun:test';

import {
  checkPlaced,
  diagram,
  layoutDiagram,
  operation,
} from '../src/index.ts';
import type { Connection, PlacedNode, PortName, PortRef, ResolvedPort, Wire } from '../src/index.ts';
import { llama3_8b } from '../examples/llama-3-8b.ts';
import { deepseekV3 } from '../examples/deepseek-v3.ts';

function oneOperation() {
  return diagram({
    id: 'connection-contract',
    title: ['Connection contract'],
    palette: { title: '#0076ba', accent: '#0076ba', repeat: '#929292' },
    main: [operation({ id: 'input', role: 'io', label: ['Input'] })],
  });
}

test('moving a stroke endpoint away from its port fails at the point path', () => {
  const placed = layoutDiagram(oneOperation());
  const invalid = {
    ...placed,
    wires: placed.wires.map((wire, index) => {
      if (index !== 0) return wire;
      const last = wire.points[wire.points.length - 1];
      if (last === undefined) throw new Error('missing endpoint');
      return {
        ...wire,
        points: [...wire.points.slice(0, -1), { x: last.x, y: last.y + 12 }],
      };
    }),
  };
  expect(checkPlaced(invalid)).toContainEqual({
    code: 'connection.endpoint',
    path: 'main[0].points[1]',
    message: expect.stringContaining('stroke end'),
  });
});

test('changing a connection to an unknown port fails at the endpoint path', () => {
  const placed = layoutDiagram(oneOperation());
  const invalid = {
    ...placed,
    connections: placed.connections.map((connection, index) =>
      index === 0
        ? { ...connection, to: { ...connection.to, name: 'missing' as PortName } }
        : connection,
    ),
  };
  expect(checkPlaced(invalid)).toContainEqual({
    code: 'port.unknown',
    path: 'main[0].to',
    message: expect.stringContaining('unknown port'),
  });
});

test('changing a port normal fails the connection direction check', () => {
  const placed = layoutDiagram(oneOperation());
  const from = placed.connections[0]?.from;
  const invalid = {
    ...placed,
    ports: placed.ports.map((port) =>
      from !== undefined && port.ref.owner === from.owner && port.ref.name === from.name
        ? { ...port, direction: 'down' as const }
        : port,
    ),
  };
  expect(checkPlaced(invalid)).toContainEqual({
    code: 'connection.direction',
    path: 'main[0].from',
    message: expect.stringContaining('down'),
  });
});

test('a legacy wire without PortRef metadata is rejected', () => {
  const placed = layoutDiagram(oneOperation());
  const legacy = {
    width: placed.width,
    height: placed.height,
    nodes: placed.nodes,
    wires: placed.wires,
  };
  expect(checkPlaced(legacy)).toContainEqual({
    code: 'connection.unresolved',
    path: 'wires[0]',
    message: expect.stringContaining('no PortRef metadata'),
  });
});

test('declared residual sharing remains valid in both real examples', () => {
  for (const doc of [llama3_8b, deepseekV3]) {
    const placed = layoutDiagram(doc);
    expect(placed.connections.filter((connection) => connection.shared).length).toBeGreaterThan(0);
    expect(checkPlaced(placed)).toEqual([]);
  }
});

test('removing a note marker prohibition is diagnosed', () => {
  const placed = layoutDiagram(llama3_8b);
  const invalid = {
    ...placed,
    connections: placed.connections.map((connection) => {
      if (connection.kind !== 'note') return connection;
      const { arrow: _arrow, ...withoutArrow } = connection;
      return withoutArrow;
    }),
  };
  expect(checkPlaced(invalid)).toContainEqual({
    code: 'connection.marker',
    path: expect.stringContaining('.marker'),
    message: expect.stringContaining('cannot carry'),
  });
});

test('a route that enters a solid box is rejected at its connection path', () => {
  const placed = layoutDiagram(oneOperation());
  const first = placed.wires[0];
  if (first?.points[0] === undefined) throw new Error('missing source point');
  const via = [{ x: first.points[0].x, y: first.points[0].y + 10 }];
  const invalid = {
    ...placed,
    connections: placed.connections.map((connection, index) =>
      index === 0 ? { ...connection, via } : connection,
    ),
    wires: placed.wires.map((wire, index) =>
      index === 0
        ? { ...wire, points: [wire.points[0]!, ...via, wire.points[wire.points.length - 1]!] }
        : wire,
    ),
  };
  expect(checkPlaced(invalid)).toContainEqual({
    code: 'connection.crossing',
    path: 'main[0]',
    message: expect.stringContaining('input'),
  });
});

test('a route point outside the canvas is reported at its point path', () => {
  const placed = layoutDiagram(oneOperation());
  const invalid = {
    ...placed,
    wires: placed.wires.map((wire, index) =>
      index === 0
        ? { ...wire, points: wire.points.map((point) => ({ ...point, x: -1 - Math.abs(point.x) })) }
        : wire,
    ),
  };
  expect(checkPlaced(invalid)).toContainEqual({
    code: 'layout.outside-canvas',
    path: 'main[0].points[0]',
    message: expect.stringContaining('canvas'),
  });
});

test('an arrow records its geometrically derived tip beyond the stroke endpoint', () => {
  const placed = layoutDiagram(oneOperation());
  const wire = placed.wires[0];
  expect(wire?.markerTip?.x).toBeCloseTo(760, 6);
  expect(wire?.markerTip?.y).toBeCloseTo(178.95, 6);
});

test('a detached marker measurement is rejected', () => {
  const placed = layoutDiagram(oneOperation());
  const invalid = {
    ...placed,
    wires: placed.wires.map((wire, index) =>
      index === 0 && wire.markerTip !== undefined
        ? { ...wire, markerTip: { ...wire.markerTip, y: wire.markerTip.y + 1 } }
        : wire,
    ),
  };
  expect(checkPlaced(invalid)).toContainEqual({
    code: 'connection.marker',
    path: 'main[0].marker',
    message: expect.stringContaining('marker'),
  });
});

test('two connections crossing away from their endpoints are rejected', () => {
  const ref = (owner: string, name: string): PortRef => ({ owner, name: name as PortName });
  const group = (key: string): PlacedNode => ({
    key,
    id: key as PlacedNode['id'],
    path: key,
    kind: 'decoration',
    rect: { x: 0, y: 0, width: 0, height: 0 },
    part: { paint: 'none' },
  });
  const port = (
    owner: string,
    name: string,
    point: { x: number; y: number },
    io: 'in' | 'out',
  ): ResolvedPort => ({
    ref: ref(owner, name),
    path: owner,
    anchor: { kind: 'point', at: point },
    direction: 'none',
    io,
    kinds: ['flow'],
    local: point,
    point,
  });
  const connections: Connection[] = [
    { from: ref('a', 'out'), to: ref('b', 'in'), kind: 'flow', path: 'first', via: [] },
    { from: ref('c', 'out'), to: ref('d', 'in'), kind: 'flow', path: 'second', via: [] },
  ];
  const points = [
    [{ x: 20, y: 20 }, { x: 180, y: 180 }],
    [{ x: 20, y: 180 }, { x: 180, y: 20 }],
  ];
  const wires: Wire[] = connections.map((connection, index) => ({
    from: connection.from.owner,
    to: connection.to.owner,
    kind: connection.kind,
    points: points[index]!,
  }));
  const ports = [
    port('a', 'out', points[0]![0]!, 'out'),
    port('b', 'in', points[0]![1]!, 'in'),
    port('c', 'out', points[1]![0]!, 'out'),
    port('d', 'in', points[1]![1]!, 'in'),
  ];
  expect(checkPlaced({
    width: 200,
    height: 200,
    nodes: ['a', 'b', 'c', 'd'].map(group),
    ports,
    connections,
    wires,
    diagnostics: [],
  })).toContainEqual({
    code: 'connection.crossing',
    path: 'second',
    message: expect.stringContaining('first'),
  });
});
