import type {
  Connection,
  Diagnostic,
  PlacedDiagram,
  PlacedNode,
  Point,
  PortDecl,
  PortDirection,
  PortName,
  PortRef,
  ResolvedPort,
  Wire,
} from './model.ts';
import { centerOf, crossesAtInterior, segmentEntersRect, snap } from './geometry.ts';
import { connectionBounds } from './connections.ts';

export function portRef(owner: string, name: string): PortRef {
  return { owner, name: name as PortName };
}

export function portKey(ref: PortRef): string {
  return JSON.stringify([ref.owner, ref.name]);
}

export function legacyPortLabel(ref: PortRef): string {
  return ref.name === 'input' || ref.name === 'output'
    ? `${ref.owner}#${ref.name}`
    : ref.owner;
}

function normal(direction: PortDirection): Point {
  switch (direction) {
    case 'up': return { x: 0, y: -1 };
    case 'right': return { x: 1, y: 0 };
    case 'down': return { x: 0, y: 1 };
    case 'left': return { x: -1, y: 0 };
    case 'none': return { x: 0, y: 0 };
  }
}

function finite(point: Point): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

export function resolvePorts(
  declarations: readonly PortDecl[],
  nodes: readonly PlacedNode[],
): { readonly ports: readonly ResolvedPort[]; readonly diagnostics: readonly Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const declarationsByKey = new Map<string, PortDecl>();
  const nodesByKey = new Map(nodes.map((node) => [node.key, node]));
  for (const declaration of declarations) {
    const key = portKey(declaration.ref);
    if (declarationsByKey.has(key)) {
      diagnostics.push({
        code: 'port.duplicate',
        path: declaration.path,
        message: `port ${declaration.ref.name} is declared twice for ${declaration.ref.owner}`,
      });
      continue;
    }
    declarationsByKey.set(key, declaration);
  }

  const resolved = new Map<string, ResolvedPort>();
  const visiting = new Set<string>();
  const resolve = (ref: PortRef): ResolvedPort | undefined => {
    const key = portKey(ref);
    const existing = resolved.get(key);
    if (existing !== undefined) return existing;
    const declaration = declarationsByKey.get(key);
    if (declaration === undefined) return undefined;
    if (visiting.has(key)) {
      diagnostics.push({
        code: 'port.invalid',
        path: declaration.path,
        message: `port forwarding cycle reaches ${ref.owner}#${ref.name}`,
      });
      return undefined;
    }
    const owner = nodesByKey.get(ref.owner);
    if (owner === undefined) {
      diagnostics.push({
        code: 'port.unknown',
        path: declaration.path,
        message: `port owner ${ref.owner} has no placed component or group`,
      });
      return undefined;
    }

    visiting.add(key);
    let point: Point | undefined;
    let inherited: ResolvedPort | undefined;
    const anchor = declaration.anchor;
    if (anchor.kind === 'center') {
      point = centerOf(owner.rect);
    } else if (anchor.kind === 'point') {
      point = { x: owner.rect.x + anchor.at.x, y: owner.rect.y + anchor.at.y };
    } else if (anchor.kind === 'edge') {
      const offsetX = anchor.offset ?? owner.rect.width / 2;
      const offsetY = anchor.offset ?? owner.rect.height / 2;
      point = {
        x: anchor.edge === 'left'
          ? owner.rect.x
          : anchor.edge === 'right'
            ? owner.rect.x + owner.rect.width
            : owner.rect.x + offsetX,
        y: anchor.edge === 'top'
          ? owner.rect.y
          : anchor.edge === 'bottom'
            ? owner.rect.y + owner.rect.height
            : owner.rect.y + offsetY,
      };
    } else {
      inherited = resolve(anchor.to);
      point = inherited?.point;
      if (inherited === undefined) {
        diagnostics.push({
          code: 'port.unknown',
          path: declaration.path,
          message: `forwarded port ${anchor.to.owner}#${anchor.to.name} did not resolve`,
        });
      }
    }
    visiting.delete(key);

    if (point !== undefined) {
      const precision = declaration.precision ?? 'round';
      point = { x: snap(point.x, precision), y: snap(point.y, precision) };
    }
    if (point === undefined || !finite(point)) {
      if (point !== undefined) {
        diagnostics.push({
          code: 'geometry.invalid',
          path: declaration.path,
          message: `port ${ref.owner}#${ref.name} resolved to non-finite coordinates`,
        });
      }
      return undefined;
    }
    const result: ResolvedPort = {
      ...declaration,
      direction: inherited?.direction ?? declaration.direction,
      io: inherited?.io ?? declaration.io,
      kinds: inherited?.kinds ?? declaration.kinds,
      local: { x: point.x - owner.rect.x, y: point.y - owner.rect.y },
      point,
    };
    resolved.set(key, result);
    return result;
  };

  for (const declaration of declarationsByKey.values()) resolve(declaration.ref);
  return { ports: [...resolved.values()], diagnostics };
}

export function resolveConnections(
  connections: readonly Connection[],
  ports: readonly ResolvedPort[],
  stroke: number,
): { readonly wires: readonly Wire[]; readonly diagnostics: readonly Diagnostic[] } {
  const byKey = new Map(ports.map((port) => [portKey(port.ref), port]));
  const diagnostics: Diagnostic[] = [];
  const wires = connections.map((connection, index) => {
    const from = byKey.get(portKey(connection.from));
    const to = byKey.get(portKey(connection.to));
    for (const [endpoint, port] of [['from', from], ['to', to]] as const) {
      if (port !== undefined) continue;
      diagnostics.push({
        code: 'port.unknown',
        path: `${connection.path}.${endpoint}`,
        message: `connection ${endpoint} has no resolved declaration`,
      });
    }
    const points = from === undefined || to === undefined
      ? []
      : [from.point, ...connection.via, to.point];
    const hasMarker = connection.arrow !== false && to?.marker !== 'never';
    const bounds = connectionBounds(points, hasMarker, stroke);
    const wire: Wire = {
      from: legacyPortLabel(connection.from),
      to: legacyPortLabel(connection.to),
      kind: connection.kind,
      points,
      ...(bounds === undefined ? {} : {
        rect: bounds.layout,
        paintRect: bounds.paint,
        ...(bounds.markerTip === undefined ? {} : { markerTip: bounds.markerTip }),
      }),
      ...(connection.accent === true ? { accent: true } : {}),
      ...(connection.arrow === false ? { arrow: false } : {}),
    };
    return wire;
  });
  return { wires, diagnostics };
}

function directionError(
  connection: Connection,
  endpoint: 'from' | 'to',
  direction: PortDirection,
  points: readonly Point[],
): Diagnostic | undefined {
  if (direction === 'none') return undefined;
  const vector = normal(direction);
  const first = endpoint === 'from' ? points[0] : points[points.length - 2];
  const next = endpoint === 'from' ? points[1] : points[points.length - 1];
  if (first === undefined || next === undefined) return undefined;
  const delta = { x: next.x - first.x, y: next.y - first.y };
  const projection = delta.x * vector.x + delta.y * vector.y;
  const valid = endpoint === 'from' ? projection > 0 : projection < 0;
  if (valid) return undefined;
  return {
    code: 'connection.direction',
    path: `${connection.path}.${endpoint}`,
    message: `${endpoint} route does not follow the port ${direction} direction`,
  };
}

export function checkConnections(placed: PlacedDiagram, stroke: number): readonly Diagnostic[] {
  const found: Diagnostic[] = [];
  if (placed.connections === undefined || placed.ports === undefined) {
    placed.wires.forEach((wire, index) => {
      found.push({
        code: 'connection.unresolved',
        path: `wires[${index}]`,
        message: `legacy ${wire.kind} wire has no PortRef metadata`,
      });
    });
    return found;
  }
  const ports = new Map(placed.ports.map((port) => [portKey(port.ref), port]));
  if (placed.connections.length !== placed.wires.length) {
    found.push({
      code: 'connection.unresolved',
      path: 'connections',
      message: `${placed.connections.length} connections produced ${placed.wires.length} wires`,
    });
  }

  placed.connections.forEach((connection, index) => {
    const wire = placed.wires[index];
    if (wire === undefined) {
      found.push({
        code: 'connection.unresolved',
        path: connection.path,
        message: 'connection has no adapted wire',
      });
      return;
    }
    const from = ports.get(portKey(connection.from));
    const to = ports.get(portKey(connection.to));
    for (const [endpoint, port, ref] of [['from', from, connection.from], ['to', to, connection.to]] as const) {
      if (port === undefined) {
        found.push({
          code: 'port.unknown',
          path: `${connection.path}.${endpoint}`,
          message: `unknown port ${ref.owner}#${ref.name}`,
        });
        continue;
      }
      if (!port.kinds.includes(connection.kind)) {
        found.push({
          code: 'port.invalid',
          path: `${connection.path}.${endpoint}`,
          message: `${connection.kind} is not allowed on ${ref.owner}#${ref.name}`,
        });
      }
      const validIO = endpoint === 'from'
        ? port.io === 'out' || port.io === 'both'
        : port.io === 'in' || port.io === 'both';
      if (!validIO) {
        found.push({
          code: 'port.invalid',
          path: `${connection.path}.${endpoint}`,
          message: `${ref.owner}#${ref.name} does not accept a ${endpoint} endpoint`,
        });
      }
    }

    if (from === undefined || to === undefined) return;
    const points = wire.points;
    if (points.length < 2 || points.some((point) => !finite(point))) {
      found.push({
        code: 'connection.endpoint',
        path: `${connection.path}.points`,
        message: 'a connection needs at least two finite points',
      });
      return;
    }
    points.forEach((point, pointIndex) => {
      if (point.x >= 0 && point.y >= 0 && point.x <= placed.width && point.y <= placed.height) return;
      found.push({
        code: 'layout.outside-canvas',
        path: `${connection.path}.points[${pointIndex}]`,
        message: `connection point ${point.x},${point.y} leaves the ${placed.width}x${placed.height} canvas`,
      });
    });
    if (!samePoint(points[0] as Point, from.point)) {
      found.push({
        code: 'connection.endpoint',
        path: `${connection.path}.points[0]`,
        message: 'stroke start differs from the resolved from port',
      });
    }
    if (!samePoint(points[points.length - 1] as Point, to.point)) {
      found.push({
        code: 'connection.endpoint',
        path: `${connection.path}.points[${points.length - 1}]`,
        message: 'stroke end differs from the resolved to port',
      });
    }
    connection.via.forEach((point, viaIndex) => {
      if (samePoint(points[viaIndex + 1] as Point, point)) return;
      found.push({
        code: 'connection.endpoint',
        path: `${connection.path}.via[${viaIndex}]`,
        message: 'adapted route differs from its intermediate point',
      });
    });
    const hasMarker = connection.arrow !== false && to.marker !== 'never';
    const expectedBounds = connectionBounds(points, hasMarker, stroke);
    if (expectedBounds?.markerTip !== undefined && wire.markerTip !== undefined) {
      if (!samePoint(expectedBounds.markerTip, wire.markerTip)) {
        found.push({
          code: 'connection.marker',
          path: `${connection.path}.marker`,
          message: 'marker tip differs from the path tangent and marker geometry',
        });
      }
    }
    if (expectedBounds !== undefined && wire.paintRect !== undefined) {
      if (!samePoint(expectedBounds.paint, wire.paintRect) ||
        expectedBounds.paint.width !== wire.paintRect.width ||
        expectedBounds.paint.height !== wire.paintRect.height
      ) {
        found.push({
          code: 'connection.marker',
          path: `${connection.path}.paint`,
          message: 'connection paint bounds differ from stroke and marker geometry',
        });
      }
      const paint = expectedBounds.paint;
      if (paint.x < 0 || paint.y < 0 || paint.x + paint.width > placed.width || paint.y + paint.height > placed.height) {
        found.push({
          code: 'layout.outside-canvas',
          path: `${connection.path}.paint`,
          message: 'connection stroke or marker paint bounds leave the canvas',
        });
      }
    }
    const fromDirection = directionError(connection, 'from', from.direction, points);
    if (fromDirection !== undefined) found.push(fromDirection);
    const toDirection = directionError(connection, 'to', to.direction, points);
    if (toDirection !== undefined) found.push(toDirection);
    if (to.marker === 'never' && connection.arrow !== false) {
      found.push({
        code: 'connection.marker',
        path: `${connection.path}.marker`,
        message: `${connection.kind} connections cannot carry an arrow marker`,
      });
    }
  });

  const solids = placed.nodes.filter((node) =>
    node.part.paint !== 'none' && node.part.paint !== 'panel'
  );
  placed.connections.forEach((connection, index) => {
    const wire = placed.wires[index];
    if (wire === undefined) return;
    for (let pointIndex = 1; pointIndex < wire.points.length; pointIndex++) {
      const start = wire.points[pointIndex - 1];
      const end = wire.points[pointIndex];
      if (start === undefined || end === undefined) continue;
      for (const node of solids) {
        if (!segmentEntersRect(start, end, node.paintRect ?? node.rect)) continue;
        found.push({
          code: 'connection.crossing',
          path: connection.path,
          message: `${connection.kind} route crosses ${node.kind} ${node.key}`,
        });
      }
    }
  });

  for (let firstIndex = 0; firstIndex < placed.connections.length; firstIndex++) {
    const first = placed.connections[firstIndex];
    if (first === undefined) continue;
    for (let secondIndex = firstIndex + 1; secondIndex < placed.connections.length; secondIndex++) {
      const second = placed.connections[secondIndex];
      if (second === undefined || first.shared === true || second.shared === true) continue;
      const firstWire = placed.wires[firstIndex];
      const secondWire = placed.wires[secondIndex];
      if (firstWire === undefined || secondWire === undefined) continue;
      let crossing = false;
      for (let a = 1; a < firstWire.points.length && !crossing; a++) {
        for (let b = 1; b < secondWire.points.length && !crossing; b++) {
          const a0 = firstWire.points[a - 1];
          const a1 = firstWire.points[a];
          const b0 = secondWire.points[b - 1];
          const b1 = secondWire.points[b];
          if (a0 === undefined || a1 === undefined || b0 === undefined || b1 === undefined) continue;
          crossing = crossesAtInterior(a0, a1, b0, b1);
        }
      }
      if (crossing) {
        found.push({
          code: 'connection.crossing',
          path: second.path,
          message: `${second.kind} route crosses ${first.kind} route at ${first.path}`,
        });
      }
    }
  }
  return found;
}
