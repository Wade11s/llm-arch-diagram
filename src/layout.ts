/**
 * Deterministic layout.
 *
 * The document is read, never changed. The layout measures, places the main
 * column in document order, then side operations, details, notes, and finally
 * the overrides. Wires are derived from the final rectangles, so a nudge or a
 * size override moves the connectors with its box.
 *
 * Nothing here reads the DOM, a clock, a locale, or a font file. Every
 * coordinate is an integer. The same document and metrics produce the same
 * rectangles on every run.
 */

import type {
  Detail,
  DetailBody,
  DiagramDoc,
  FlowNode,
  Junction,
  Metrics,
  MoE,
  NodeId,
  Note,
  Operation,
  Override,
  PlacedDiagram,
  PlacedNode,
  PlacedPart,
  Point,
  Rect,
  RichText,
  Row,
  Stack,
  SwiGLU,
  TextWeight,
  Wire,
  WireKind,
} from './model.ts';
import { DEFAULT_METRICS } from './metrics.ts';
import { measureRichText, widthOf } from './text-width.ts';

const PLAIN: TextWeight = 400;

// ---------------------------------------------------------------------------
// Placement primitives
// ---------------------------------------------------------------------------

type AnchorSide = 'top' | 'bottom' | 'left' | 'right' | 'center';

interface Anchor {
  readonly side: AnchorSide;
  readonly offset?: number;
}

interface Placement {
  readonly key: string;
  readonly rect: Rect;
  readonly exit: Anchor;
  readonly entry: Anchor;
  readonly items: readonly PlacedNode[];
  readonly wires: readonly WireSpec[];
}

type WireSpec =
  | {
      readonly kind: 'flow';
      readonly from: string;
      readonly to: string;
      readonly fromAnchor: Anchor;
      readonly toAnchor: Anchor;
    }
  | { readonly kind: 'side' | 'detail' | 'note'; readonly from: string; readonly to: string }
  | {
      readonly kind: 'residual';
      readonly from: string;
      readonly to: string;
      readonly lane: string;
      readonly laneOffset: number;
    }
  | { readonly kind: 'feed'; readonly from: string; readonly to: string; readonly offset: number }
  | {
      readonly kind: 'bus';
      readonly from: string;
      readonly to: string;
      readonly children: readonly string[];
      readonly offset: number;
    };

const TOP: Anchor = { side: 'top' };
const BOTTOM: Anchor = { side: 'bottom' };

function rect(x: number, y: number, width: number, height: number): Rect {
  return { x, y, width, height };
}

function centerX(area: Rect): number {
  return area.x + Math.round(area.width / 2);
}

function centerY(area: Rect): number {
  return area.y + Math.round(area.height / 2);
}

function node(
  id: NodeId,
  key: string,
  path: string,
  kind: PlacedNode['kind'],
  area: Rect,
  part: PlacedPart,
): PlacedNode {
  return { key, id, path, kind, rect: area, part };
}

function box(
  id: NodeId,
  key: string,
  path: string,
  area: Rect,
  runs: RichText,
  tone: 'plain' | 'muted' | 'emphasis',
  fontSize: number,
  weight: TextWeight = PLAIN,
  align: 'center' | 'start' = 'center',
): PlacedNode {
  return node(id, key, path, 'operation', area, {
    paint: 'box',
    tone,
    align,
    runs,
    fontSize,
    weight,
  });
}

function text(
  id: NodeId,
  key: string,
  path: string,
  area: Rect,
  runs: RichText,
  tone: 'ink' | 'muted' | 'accent',
  align: 'start' | 'center' | 'end',
  fontSize: number,
  weight: TextWeight,
): PlacedNode {
  return node(id, key, path, 'decoration', area, {
    paint: 'text',
    runs,
    tone,
    align,
    fontSize,
    weight,
  });
}

function operationHeight(node: Operation, m: Metrics): number {
  return node.role === 'io' ? m.node.ioHeight : m.node.operationHeight;
}

function flow(
  lower: Placement,
  upper: Placement,
): Extract<WireSpec, { kind: 'flow' }> {
  return {
    kind: 'flow',
    from: lower.key,
    to: upper.key,
    fromAnchor: lower.exit,
    toAnchor: upper.entry,
  };
}

// ---------------------------------------------------------------------------
// Flow nodes
// ---------------------------------------------------------------------------

function placeFlow(
  flowNode: FlowNode,
  x: number,
  width: number,
  top: number,
  path: string,
  m: Metrics,
  laneX: number | undefined,
): Placement {
  switch (flowNode.kind) {
    case 'operation':
      return placeOperation(flowNode, x, width, top, path, m, laneX);
    case 'junction':
      return placeJunction(flowNode, x, width, top, path, m);
    case 'row':
      return placeRow(flowNode, x, width, top, path, m, laneX);
    case 'residual':
      return placeResidual(flowNode, x, width, top, path, m, laneX);
    case 'stack':
      return placeStack(flowNode, x, width, top, path, m, laneX);
    default: {
      const _exhaustive: never = flowNode;
      return _exhaustive;
    }
  }
}

function placeOperation(
  op: Operation,
  x: number,
  width: number,
  top: number,
  path: string,
  m: Metrics,
  laneX: number | undefined,
): Placement {
  const height = operationHeight(op, m);
  const area = rect(x, top, width, height);
  const items = [
    box(
      op.id,
      op.id,
      path,
      area,
      op.label,
      op.tone ?? 'plain',
      m.type.node,
      PLAIN,
      'center',
    ),
  ];
  const wires: WireSpec[] = [];

  if (op.side !== undefined) {
    const sideHeight = m.node.operationHeight;
    const sideX = laneX ?? x - m.gaps.row - m.columns.side;
    const sideArea = rect(
      sideX,
      top + Math.floor((height - sideHeight) / 2),
      m.columns.side,
      sideHeight,
    );
    items.push(
      box(
        op.side.id,
        op.side.id,
        `${path}.side`,
        sideArea,
        op.side.label,
        'plain',
        m.type.node,
      ),
    );
    wires.push({ kind: 'side', from: op.side.id, to: op.id });
  }

  return { key: op.id, rect: area, exit: TOP, entry: BOTTOM, items, wires };
}

function placeJunction(
  junctionNode: Junction,
  x: number,
  width: number,
  top: number,
  path: string,
  m: Metrics,
): Placement {
  const size = m.node.junctionSize;
  const area = rect(x + Math.floor((width - size) / 2), top, size, size);
  const items = [
    node(junctionNode.id, junctionNode.id, path, 'junction', area, {
      paint: 'operator',
      operator: junctionNode.operator,
    }),
  ];
  return { key: junctionNode.id, rect: area, exit: TOP, entry: BOTTOM, items, wires: [] };
}

function childHeight(child: Operation | Junction, m: Metrics): number {
  return child.kind === 'junction' ? m.node.junctionSize : operationHeight(child, m);
}

function placeRow(
  row: Row,
  x: number,
  width: number,
  top: number,
  path: string,
  m: Metrics,
  laneX: number | undefined,
): Placement {
  const count = row.children.length;
  const height = Math.max(...row.children.map((child) => childHeight(child, m)));
  const slot = Math.floor((width - m.gaps.row * (count - 1)) / count);
  const items: PlacedNode[] = [
    node(row.id, row.id, path, 'row', rect(x, top, width, height), { paint: 'none' }),
  ];
  const wires: WireSpec[] = [];
  const keys: string[] = [];

  row.children.forEach((child, index) => {
    const slotX = x + index * (slot + m.gaps.row);
    const childTop = top + Math.floor((height - childHeight(child, m)) / 2);
    const placed = placeFlow(child, slotX, slot, childTop, `${path}.children[${index}]`, m, laneX);
    items.push(...placed.items);
    wires.push(...placed.wires);
    keys.push(placed.key);
  });

  const offset = Math.floor(m.gaps.row / 2);
  wires.push({ kind: 'bus', from: row.id, to: row.id, children: keys, offset });
  for (const key of keys) {
    wires.push({ kind: 'feed', from: row.id, to: key, offset });
  }

  return {
    key: row.id,
    rect: rect(x, top, width, height),
    exit: TOP,
    entry: { side: 'bottom', offset },
    items,
    wires,
  };
}

function placeResidual(
  residualNode: Extract<FlowNode, { kind: 'residual' }>,
  x: number,
  width: number,
  top: number,
  path: string,
  m: Metrics,
  laneX: number | undefined,
): Placement {
  const size = m.node.junctionSize;
  const plusKey = `${residualNode.id}#plus`;
  const plusArea = rect(x + Math.floor((width - size) / 2), top, size, size);
  const items: PlacedNode[] = [
    node(residualNode.id, residualNode.id, path, 'residual', rect(x, top, width, 0), {
      paint: 'none',
    }),
    node(residualNode.id, plusKey, `${path}.plus`, 'junction', plusArea, {
      paint: 'operator',
      operator: 'add',
    }),
  ];
  const wires: WireSpec[] = [];
  const placements: Placement[] = [];
  let cursor = top + size + m.gaps.stack;

  residualNode.children.forEach((child, index) => {
    const placed = placeOperation(child, x, width, cursor, `${path}.children[${index}]`, m, laneX);
    placements.push(placed);
    items.push(...placed.items);
    wires.push(...placed.wires);
    cursor = placed.rect.y + placed.rect.height + m.gaps.row;
  });

  const height = cursor - m.gaps.row - top;
  const container = items[0];
  items[0] = { ...container, rect: rect(x, top, width, height) };

  placements.forEach((placed, index) => {
    if (index > 0) {
      wires.push(flow(placed, placements[index - 1]));
    }
  });

  const first = placements[0];
  if (first !== undefined) {
    wires.push({
      kind: 'flow',
      from: first.key,
      to: plusKey,
      fromAnchor: first.exit,
      toAnchor: BOTTOM,
    });
  }

  const last = placements[placements.length - 1];
  if (last !== undefined) {
    wires.push({
      kind: 'residual',
      from: last.key,
      to: plusKey,
      lane: residualNode.id,
      laneOffset: m.lanes.residual,
    });
  }

  return {
    key: residualNode.id,
    rect: rect(x, top, width, height),
    exit: TOP,
    entry: BOTTOM,
    items,
    wires,
  };
}

function placeStack(
  stackNode: Stack,
  x: number,
  width: number,
  top: number,
  path: string,
  m: Metrics,
  laneX: number | undefined,
): Placement {
  const repeatGutter =
    stackNode.repeat === undefined ? 0 : m.node.repeat + m.node.brace + m.gaps.stack;
  // A lane already reserved further out keeps every side operation on it, so a
  // nested repeat gutter never pushes a side box into its own brace.
  const ownsLane = laneX === undefined && hasSideOps(stackNode.children);
  const sideGutter = ownsLane ? m.columns.side + m.gaps.row : 0;
  const innerLaneX = ownsLane ? x + m.panel.paddingX : laneX;
  const gutter = repeatGutter + sideGutter;
  const innerX = x + m.panel.paddingX + gutter;
  const innerWidth = width - m.panel.paddingX * 2 - gutter;
  const innerTop = top + m.panel.paddingY;
  const sequence = placeSequence(
    stackNode.children,
    (index) => `${path}.children[${index}]`,
    innerX,
    innerWidth,
    innerTop,
    m,
    innerLaneX,
  );
  const height = sequence.height + m.panel.paddingY * 2;
  const area = rect(x, top, width, height);
  const items: PlacedNode[] = [
    node(stackNode.id, stackNode.id, path, 'stack', area, {
      paint: 'panel',
      tone: stackNode.tone,
      dashed: false,
    }),
    ...sequence.items,
  ];
  const wires: WireSpec[] = [...sequence.wires];

  if (stackNode.repeat !== undefined) {
    const braceArea = rect(
      x + m.panel.paddingX + m.node.repeat,
      innerTop,
      m.node.brace,
      sequence.height,
    );
    items.push(
      node(stackNode.id, `${stackNode.id}#brace`, `${path}.repeat`, 'decoration', braceArea, {
        paint: 'brace',
      }),
    );
    items.push(
      text(
        stackNode.id,
        `${stackNode.id}#count`,
        `${path}.repeat`,
        rect(
          x + m.panel.paddingX,
          innerTop + Math.floor((sequence.height - m.type.line) / 2),
          m.node.repeat,
          m.type.line,
        ),
        [{ em: String(stackNode.repeat.times) }, ' ×'],
        'ink',
        'end',
        m.type.note,
        PLAIN,
      ),
    );
  }

  return { key: stackNode.id, rect: area, exit: TOP, entry: BOTTOM, items, wires };
}

function placeSequence(
  nodes: readonly FlowNode[],
  pathAt: (index: number) => string,
  x: number,
  width: number,
  top: number,
  m: Metrics,
  laneX: number | undefined,
): { readonly items: readonly PlacedNode[]; readonly wires: readonly WireSpec[]; readonly height: number } {
  const items: PlacedNode[] = [];
  const wires: WireSpec[] = [];
  const placements: Placement[] = [];
  let cursor = top;

  nodes.forEach((flowNode, index) => {
    const placed = placeFlow(flowNode, x, width, cursor, pathAt(index), m, laneX);
    placements.push(placed);
    items.push(...placed.items);
    wires.push(...placed.wires);
    cursor = placed.rect.y + placed.rect.height + m.gaps.row;
  });

  placements.forEach((placed, index) => {
    if (index > 0) {
      wires.push(flow(placed, placements[index - 1]));
    }
  });

  return { items, wires, height: Math.max(0, cursor - m.gaps.row - top) };
}

// ---------------------------------------------------------------------------
// Detail bodies
// ---------------------------------------------------------------------------

function placeDetail(
  detailNode: Detail,
  x: number,
  top: number,
  path: string,
  m: Metrics,
): { readonly items: readonly PlacedNode[]; readonly wires: readonly WireSpec[]; readonly height: number } {
  const width = m.columns.detail;
  const headerHeight = detailNode.title === undefined ? 0 : m.node.detailHeader;
  const bodyX = x + m.panel.paddingX;
  const bodyTop = top + m.panel.paddingY + headerHeight;
  const bodyWidth = width - m.panel.paddingX * 2;
  const body = placeBody(detailNode.body, bodyX, bodyWidth, bodyTop, path, detailNode.id, m);
  const height = m.panel.paddingY * 2 + headerHeight + body.height;

  const items: PlacedNode[] = [
    node(detailNode.id, detailNode.id, path, 'detail', rect(x, top, width, height), {
      paint: 'panel',
      tone: detailNode.tone,
      dashed: true,
    }),
  ];

  if (detailNode.title !== undefined) {
    items.push(
      text(
        detailNode.id,
        `${detailNode.id}#title`,
        `${path}.title`,
        rect(bodyX, top + m.panel.paddingY, bodyWidth, m.type.line),
        detailNode.title,
        'ink',
        'start',
        m.type.note,
        m.type.strong,
      ),
    );
  }

  return { items: [...items, ...body.items], wires: body.wires, height };
}

function placeBody(
  body: DetailBody,
  x: number,
  width: number,
  top: number,
  path: string,
  owner: NodeId,
  m: Metrics,
): { readonly items: readonly PlacedNode[]; readonly wires: readonly WireSpec[]; readonly height: number } {
  switch (body.kind) {
    case 'stack': {
      const placed = placeFlow(body, x, width, top, `${path}.body`, m, undefined);
      return { items: placed.items, wires: placed.wires, height: placed.rect.height };
    }
    case 'swiglu':
      return placeSwiGLU(body, x, width, top, `${path}.body`, owner, m);
    case 'moe':
      return placeMoE(body, x, width, top, `${path}.body`, owner, m);
    default: {
      const _exhaustive: never = body;
      return _exhaustive;
    }
  }
}

function placeSwiGLU(
  body: SwiGLU,
  x: number,
  width: number,
  top: number,
  path: string,
  owner: NodeId,
  m: Metrics,
): { readonly items: readonly PlacedNode[]; readonly wires: readonly WireSpec[]; readonly height: number } {
  const height = m.node.operationHeight;
  const gap = m.gaps.row;
  const size = m.node.junctionSize;
  const half = Math.floor((width - gap) / 2);

  const outputKey = `${owner}#swiglu-output`;
  const multiplyKey = `${owner}#swiglu-multiply`;
  const bandKey = `${owner}#swiglu-band`;
  const activationKey = `${owner}#swiglu-activation`;
  const gateKey = `${owner}#swiglu-gate`;
  const inputKey = `${owner}#swiglu-input`;

  const outputArea = rect(x, top, width, height);
  const multiplyArea = rect(x + Math.floor((width - size) / 2), top + height + gap, size, size);
  const bandTop = top + height + gap + size + gap;
  const activationArea = rect(x, bandTop, half, height);
  const gateArea = rect(x + half + gap, bandTop, width - half - gap, height);
  const inputTop = bandTop + height + gap;
  const inputArea = rect(x, inputTop, width, height);

  const items: PlacedNode[] = [
    box(owner, outputKey, `${path}.output`, outputArea, body.output, 'plain', m.type.node),
    node(owner, multiplyKey, `${path}.multiply`, 'junction', multiplyArea, {
      paint: 'operator',
      operator: 'multiply',
    }),
    node(owner, bandKey, `${path}.band`, 'row', rect(x, bandTop, width, height), { paint: 'none' }),
    box(owner, activationKey, `${path}.activation`, activationArea, body.activation, 'plain', m.type.node),
    box(owner, gateKey, `${path}.gate`, gateArea, body.gate, 'plain', m.type.node),
    box(owner, inputKey, `${path}.input`, inputArea, body.input, 'plain', m.type.node),
  ];

  const offset = Math.floor(gap / 2);
  const wires: WireSpec[] = [
    {
      kind: 'flow',
      from: inputKey,
      to: bandKey,
      fromAnchor: TOP,
      toAnchor: { side: 'bottom', offset },
    },
    { kind: 'bus', from: bandKey, to: bandKey, children: [activationKey, gateKey], offset },
    { kind: 'feed', from: bandKey, to: activationKey, offset },
    { kind: 'feed', from: bandKey, to: gateKey, offset },
    {
      kind: 'flow',
      from: activationKey,
      to: multiplyKey,
      fromAnchor: TOP,
      toAnchor: BOTTOM,
    },
    { kind: 'flow', from: gateKey, to: multiplyKey, fromAnchor: TOP, toAnchor: BOTTOM },
    { kind: 'flow', from: multiplyKey, to: outputKey, fromAnchor: TOP, toAnchor: BOTTOM },
  ];

  return { items, wires, height: inputTop + height - top };
}

function placeMoE(
  body: MoE,
  x: number,
  width: number,
  top: number,
  path: string,
  owner: NodeId,
  m: Metrics,
): { readonly items: readonly PlacedNode[]; readonly wires: readonly WireSpec[]; readonly height: number } {
  const height = m.node.operationHeight;
  const gap = m.gaps.row;
  const size = m.node.junctionSize;
  const expertWidth = Math.floor((width - gap * 2 - m.node.ellipsis) / 2);
  const bandTop = top + size + gap;

  const sumKey = `${owner}#moe-sum`;
  const bandKey = `${owner}#moe-experts`;
  const sharedKey = `${owner}#moe-shared`;
  const routedKey = `${owner}#moe-routed`;
  const ellipsisKey = `${owner}#moe-ellipsis`;
  const routerKey = `${owner}#moe-router`;

  const sumArea = rect(x + Math.floor((width - size) / 2), top, size, size);
  const sharedArea = rect(x, bandTop, expertWidth, height);
  const routedArea = rect(x + width - expertWidth, bandTop, expertWidth, height);
  const ellipsisWidth = routedArea.x - (sharedArea.x + sharedArea.width);
  const ellipsisArea = rect(
    sharedArea.x + sharedArea.width + Math.floor((ellipsisWidth - m.node.ellipsis) / 2),
    bandTop + Math.floor((height - m.type.line) / 2),
    m.node.ellipsis,
    m.type.line,
  );
  const routerWidth = Math.floor(width / 2);
  const badgeTop = bandTop + height + m.gaps.badge;
  const routerTop = badgeTop + m.node.badge + gap;
  const routerArea = rect(
    x + Math.floor((width - routerWidth) / 2),
    routerTop,
    routerWidth,
    height,
  );

  const items: PlacedNode[] = [
    node(owner, sumKey, `${path}.sum`, 'junction', sumArea, { paint: 'operator', operator: 'add' }),
    node(owner, bandKey, `${path}.experts`, 'row', rect(x, bandTop, width, height), { paint: 'none' }),
    box(owner, sharedKey, `${path}.shared`, sharedArea, body.shared.label, 'plain', m.type.node),
    box(owner, routedKey, `${path}.routed`, routedArea, body.routed.label, 'plain', m.type.node),
    node(owner, ellipsisKey, `${path}.ellipsis`, 'decoration', ellipsisArea, {
      paint: 'ellipsis',
    }),
    box(owner, routerKey, `${path}.router`, routerArea, body.router, 'plain', m.type.node),
  ];

  items.push(badge(owner, `${owner}#moe-shared-badge`, `${path}.shared.badge`, sharedArea, body.shared.badge, false, m));
  items.push(badge(owner, `${owner}#moe-routed-badge`, `${path}.routed.badge`, routedArea, body.routed.badge, true, m));

  const offset = Math.floor(gap / 2);
  const wires: WireSpec[] = [
    {
      kind: 'flow',
      from: routerKey,
      to: bandKey,
      fromAnchor: TOP,
      toAnchor: { side: 'bottom', offset },
    },
    { kind: 'bus', from: bandKey, to: bandKey, children: [sharedKey, routedKey], offset },
    { kind: 'feed', from: bandKey, to: sharedKey, offset },
    { kind: 'feed', from: bandKey, to: routedKey, offset },
    { kind: 'flow', from: sharedKey, to: sumKey, fromAnchor: TOP, toAnchor: BOTTOM },
    { kind: 'flow', from: routedKey, to: sumKey, fromAnchor: TOP, toAnchor: BOTTOM },
  ];

  return { items, wires, height: routerArea.y + routerArea.height - top };
}

function badge(
  owner: NodeId,
  key: string,
  path: string,
  anchor: Rect,
  label: string,
  emphasis: boolean,
  m: Metrics,
): PlacedNode {
  const width = Math.max(
    m.node.badge,
    widthOf(label, m.type.badge, m.type.strong) + m.node.badgePadding * 2,
  );
  // The badge sits outside its expert box, flush with the box's right edge, so
  // it can never cover the expert label however wide the box or the badge is.
  return node(
    owner,
    key,
    path,
    'decoration',
    rect(
      anchor.x + anchor.width - width,
      anchor.y + anchor.height + m.gaps.badge,
      width,
      m.node.badge,
    ),
    {
      paint: 'badge',
      text: label,
      emphasis,
      fontSize: m.type.badge,
      weight: m.type.strong,
    },
  );
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

function noteHeight(note: Note, m: Metrics): number {
  const lines =
    (note.text === undefined ? 0 : measureRichText(note.text, m.type.note).count) +
    (note.bullets ?? []).reduce(
      (total, bullet) => total + measureRichText(bullet, m.type.note).count,
      0,
    );
  const spelling = lines === 0 ? 1 : lines;
  const gaps = note.text !== undefined && (note.bullets ?? []).length > 0 ? m.gaps.badge : 0;
  return Math.max(m.node.noteMinHeight, spelling * m.type.line + gaps);
}

function placeNote(
  note: Note,
  area: Rect,
  path: string,
  m: Metrics,
): { readonly item: PlacedNode; readonly wires: readonly WireSpec[] } {
  const item = node(note.id, note.id, path, 'note', area, {
    paint: 'note',
    ...(note.text !== undefined ? { runs: note.text } : {}),
    bullets: note.bullets ?? [],
    fontSize: m.type.note,
    weight: PLAIN,
  });
  const wires: WireSpec[] =
    note.anchor === undefined ? [] : [{ kind: 'note', from: note.anchor, to: note.id }];
  return { item, wires };
}

// ---------------------------------------------------------------------------
// Feature scans
// ---------------------------------------------------------------------------

function hasSideOps(nodes: readonly FlowNode[]): boolean {
  return nodes.some((node) => {
    switch (node.kind) {
      case 'operation':
        return node.side !== undefined;
      case 'row':
      case 'residual':
      case 'stack':
        return hasSideOps(node.children);
      case 'junction':
        return false;
      default: {
        const _exhaustive: never = node;
        return _exhaustive;
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Overrides and wires
// ---------------------------------------------------------------------------

function overridePath(id: string, paths: ReadonlyMap<string, string>): string | undefined {
  return paths.get(id);
}

function applyOverrides(
  items: readonly PlacedNode[],
  overrides: Readonly<Record<string, Override>>,
  paths: ReadonlyMap<string, string>,
): readonly PlacedNode[] {
  let next = [...items];

  for (const key of Object.keys(overrides).sort()) {
    const override = overrides[key];
    const path = overridePath(key, paths);
    if (override === undefined || path === undefined) continue;

    if (override.kind === 'nudge') {
      const dx = Math.round(override.dx);
      const dy = Math.round(override.dy);
      next = next.map((item) => {
        const inside = item.path === path || item.path.startsWith(`${path}.`);
        if (!inside) return item;
        return {
          ...item,
          rect: rect(item.rect.x + dx, item.rect.y + dy, item.rect.width, item.rect.height),
        };
      });
      continue;
    }

    const width = Math.max(1, Math.round(override.width));
    const height = Math.max(1, Math.round(override.height));
    next = next.map((item) =>
      item.path === path ? { ...item, rect: rect(item.rect.x, item.rect.y, width, height) } : item,
    );
  }

  return next;
}

function anchorPoint(area: Rect, anchor: Anchor): Point {
  const x = centerX(area);
  const y = centerY(area);
  const offset = anchor.offset ?? 0;
  switch (anchor.side) {
    case 'top':
      return { x, y: area.y + offset };
    case 'bottom':
      return { x, y: area.y + area.height + offset };
    case 'left':
      return { x: area.x + offset, y };
    case 'right':
      return { x: area.x + area.width + offset, y };
    case 'center':
      return { x: x + offset, y };
    default: {
      const _exhaustive: never = anchor.side;
      return _exhaustive;
    }
  }
}

function dedupe(points: readonly Point[]): readonly Point[] {
  const out: Point[] = [];
  for (const point of points) {
    const previous = out[out.length - 1];
    if (previous !== undefined && previous.x === point.x && previous.y === point.y) continue;
    out.push(point);
  }
  return out;
}

function elbow(from: Point, to: Point, lane: number): readonly Point[] {
  const x = Math.min(Math.max(lane, Math.min(from.x, to.x)), Math.max(from.x, to.x));
  return dedupe([from, { x, y: from.y }, { x, y: to.y }, to]);
}

function materialize(
  specs: readonly WireSpec[],
  items: readonly PlacedNode[],
  m: Metrics,
): readonly Wire[] {
  const areas = new Map<string, Rect>();
  for (const item of items) {
    if (!areas.has(item.key)) areas.set(item.key, item.rect);
  }

  const wires: Wire[] = [];
  for (const spec of specs) {
    const from = areas.get(spec.from);
    const to = areas.get(spec.to);
    if (from === undefined || to === undefined) continue;

    let points: readonly Point[];
    switch (spec.kind) {
      case 'flow': {
        const start = anchorPoint(from, spec.fromAnchor);
        const end = anchorPoint(to, spec.toAnchor);
        points =
          start.x === end.x
            ? dedupe([start, end])
            : dedupe([
                start,
                { x: start.x, y: Math.round((start.y + end.y) / 2) },
                { x: end.x, y: Math.round((start.y + end.y) / 2) },
                end,
              ]);
        break;
      }
      case 'side':
        points = dedupe([anchorPoint(from, { side: 'right' }), anchorPoint(to, { side: 'left' })]);
        break;
      case 'detail': {
        const start = anchorPoint(from, { side: 'right' });
        const end = anchorPoint(to, { side: 'left' });
        points =
          end.x <= start.x
            ? dedupe([start, end])
            : [start, { x: Math.max(start.x, end.x - m.lanes.detail), y: start.y }, {
                x: Math.max(start.x, end.x - m.lanes.detail),
                y: end.y,
              }, end];
        break;
      }
      case 'note': {
        const left = to.x + to.width <= from.x;
        const right = to.x >= from.x + from.width;
        // A note in a side lane is reached through that lane whichever way it
        // sits vertically, so a leader never cuts down through the main column.
        if (left || right) {
          const start = anchorPoint(from, { side: left ? 'left' : 'right' });
          const end = anchorPoint(to, { side: left ? 'right' : 'left' });
          const lane = left
            ? Math.min(start.x, end.x + m.lanes.note)
            : Math.max(start.x, end.x - m.lanes.note);
          points =
            start.y === end.y
              ? dedupe([start, end])
              : dedupe([start, { x: lane, y: start.y }, { x: lane, y: end.y }, end]);
          break;
        }
        const below = to.y >= from.y + from.height;
        if (below) {
          const start = anchorPoint(from, { side: 'bottom' });
          const end = anchorPoint(to, { side: 'top' });
          const lane = Math.max(start.y, end.y - m.lanes.note);
          points =
            start.x === end.x
              ? dedupe([start, end])
              : dedupe([start, { x: start.x, y: lane }, { x: end.x, y: lane }, end]);
          break;
        }
        const start = anchorPoint(from, { side: 'top' });
        const end = anchorPoint(to, { side: 'bottom' });
        const lane = Math.min(start.y, end.y + m.lanes.note);
        points =
          start.x === end.x
            ? dedupe([start, end])
            : dedupe([start, { x: start.x, y: lane }, { x: end.x, y: lane }, end]);
        break;
      }
      case 'residual': {
        const start = anchorPoint(from, { side: 'bottom' });
        const end = anchorPoint(to, { side: 'right' });
        const laneArea = areas.get(spec.lane);
        const lane =
          (laneArea === undefined ? from.x + from.width : laneArea.x + laneArea.width) +
          spec.laneOffset;
        points = dedupe([
          start,
          { x: lane, y: start.y },
          { x: lane, y: end.y },
          end,
        ]);
        break;
      }
      case 'bus': {
        const centers = spec.children
          .map((key) => areas.get(key))
          .filter((area): area is Rect => area !== undefined)
          .map((area) => centerX(area));
        if (centers.length < 2) continue;
        const y = from.y + from.height + spec.offset;
        const min = Math.min(...centers);
        const max = Math.max(...centers);
        if (min === max) continue;
        points = [
          { x: min, y },
          { x: max, y },
        ];
        break;
      }
      case 'feed': {
        const y = from.y + from.height + spec.offset;
        const x = centerX(to);
        points = dedupe([
          { x, y },
          { x, y: to.y + to.height },
        ]);
        break;
      }
      default: {
        const _exhaustive: never = spec;
        return _exhaustive;
      }
    }

    if (points.length < 2) continue;
    wires.push({ from: spec.from, to: spec.to, kind: kindOf(spec), points });
  }

  return wires;
}

function kindOf(spec: WireSpec): WireKind {
  switch (spec.kind) {
    case 'flow':
    case 'side':
    case 'detail':
    case 'note':
    case 'residual':
    case 'bus':
      return spec.kind;
    case 'feed':
      return 'flow';
    default: {
      const _exhaustive: never = spec;
      return _exhaustive;
    }
  }
}

// ---------------------------------------------------------------------------
// Diagram
// ---------------------------------------------------------------------------

export function layoutDiagram(doc: DiagramDoc, metrics: Metrics = DEFAULT_METRICS): PlacedDiagram {
  const m = metrics;
  const leftNotes = doc.notes.filter((note) => note.place === 'left');
  const rightNotes = doc.notes.filter((note) => note.place === 'right');
  const footerNotes = doc.notes.filter((note) => note.place === 'footer');
  // A detail-column note is a commentary on the details above it, so it takes
  // the detail column and the detail width instead of a footer lane.
  const detailNotes = doc.notes.filter((note) => note.place === 'detail');

  const sideOps = hasSideOps(doc.main);
  const reserveSide = sideOps ? m.columns.side + m.gaps.row : 0;
  const reserveLeft = leftNotes.length > 0 ? m.columns.note + m.gaps.note : 0;
  // The side lane sits just outside the left note lane: one reserved lane per
  // feature, so a side box never shares a column with a note.
  const laneX = sideOps ? m.canvas.marginX + reserveLeft : undefined;
  const mainX = m.canvas.marginX + reserveLeft + reserveSide;
  const mainRight = mainX + m.columns.main;
  const rightNoteX = mainRight + m.gaps.detail;
  const detailX =
    rightNotes.length > 0
      ? rightNoteX + m.columns.note + m.gaps.detail
      : mainRight + m.gaps.detail;
  const contentRight =
    doc.details.length > 0
      ? detailX + m.columns.detail
      : rightNotes.length > 0
        ? rightNoteX + m.columns.note
        : mainRight;
  const width = doc.width ?? contentRight + m.canvas.marginX;
  const innerWidth = width - m.canvas.marginX * 2;

  const items: PlacedNode[] = [];
  const wires: WireSpec[] = [];
  const paths = new Map<string, string>();

  const titleArea = rect(m.canvas.marginX, m.canvas.marginY, innerWidth, m.type.titleLine);
  items.push(
    text(
      doc.id,
      `${doc.id}#title`,
      'title',
      titleArea,
      doc.title,
      'accent',
      'start',
      m.type.title,
      m.type.strong,
    ),
  );

  const contentTop = m.canvas.marginY + m.type.titleLine + m.gaps.section;
  const main = placeSequence(
    doc.main,
    (index) => `main[${index}]`,
    mainX,
    m.columns.main,
    contentTop,
    m,
    laneX,
  );
  items.push(...main.items);
  wires.push(...main.wires);
  const mainBottom = contentTop + main.height;

  let detailCursor = contentTop;
  let detailBottom = contentTop;
  doc.details.forEach((detailNode, index) => {
    const placed = placeDetail(detailNode, detailX, detailCursor, `details[${index}]`, m);
    items.push(...placed.items);
    wires.push(...placed.wires);
    wires.push({ kind: 'detail', from: detailNode.anchor, to: detailNode.id });
    detailCursor += placed.height + m.gaps.detail;
    detailBottom = detailCursor - m.gaps.detail;
  });

  const areas = new Map<string, Rect>();
  const byPath = new Map<string, Rect>();
  for (const item of items) {
    if (!areas.has(item.key)) areas.set(item.key, item.rect);
    if (!byPath.has(item.path)) byPath.set(item.path, item.rect);
    if (!paths.has(item.id)) paths.set(item.id, item.path);
  }

  const anchorArea = (id: NodeId): Rect | undefined => {
    const path = paths.get(id);
    return path === undefined ? undefined : byPath.get(path);
  };

  let leftCursor = contentTop;
  for (const noteItem of leftNotes) {
    const height = noteHeight(noteItem, m);
    const anchor = noteItem.anchor === undefined ? undefined : anchorArea(noteItem.anchor);
    const wanted =
      anchor === undefined
        ? leftCursor
        : anchor.y + Math.round(anchor.height / 2) - Math.round(height / 2);
    const y = Math.max(leftCursor, wanted);
    const placed = placeNote(noteItem, rect(m.canvas.marginX, y, m.columns.note, height), `notes[${doc.notes.indexOf(noteItem)}]`, m);
    items.push(placed.item);
    wires.push(...placed.wires);
    leftCursor = y + height + m.gaps.note;
  }

  let rightCursor = contentTop;
  for (const noteItem of rightNotes) {
    const height = noteHeight(noteItem, m);
    const anchor = noteItem.anchor === undefined ? undefined : anchorArea(noteItem.anchor);
    const wanted =
      anchor === undefined
        ? rightCursor
        : anchor.y + Math.round(anchor.height / 2) - Math.round(height / 2);
    const y = Math.max(rightCursor, wanted);
    const placed = placeNote(noteItem, rect(rightNoteX, y, m.columns.note, height), `notes[${doc.notes.indexOf(noteItem)}]`, m);
    items.push(placed.item);
    wires.push(...placed.wires);
    rightCursor = y + height + m.gaps.note;
  }

  let detailNoteCursor = detailCursor;
  let detailNoteBottom = detailBottom;
  for (const noteItem of detailNotes) {
    const height = noteHeight(noteItem, m);
    const placed = placeNote(
      noteItem,
      rect(detailX, detailNoteCursor, m.columns.detail, height),
      `notes[${doc.notes.indexOf(noteItem)}]`,
      m,
    );
    items.push(placed.item);
    wires.push(...placed.wires);
    detailNoteCursor += height + m.gaps.detail;
    detailNoteBottom = detailNoteCursor - m.gaps.detail;
  }

  let contentBottom = Math.max(mainBottom, detailBottom, detailNoteBottom);
  if (leftNotes.length > 0) contentBottom = Math.max(contentBottom, leftCursor - m.gaps.note);
  if (rightNotes.length > 0) contentBottom = Math.max(contentBottom, rightCursor - m.gaps.note);

  let footerBottom = contentBottom;
  if (footerNotes.length > 0) {
    const footerTop = contentBottom + m.gaps.section;
    const each = Math.floor(
      (innerWidth - m.gaps.note * (footerNotes.length - 1)) / footerNotes.length,
    );
    let tallest = 0;
    footerNotes.forEach((noteItem, index) => {
      const height = noteHeight(noteItem, m);
      tallest = Math.max(tallest, height);
      const placed = placeNote(
        noteItem,
        rect(m.canvas.marginX + index * (each + m.gaps.note), footerTop, each, height),
        `notes[${doc.notes.indexOf(noteItem)}]`,
        m,
      );
      items.push(placed.item);
      wires.push(...placed.wires);
    });
    footerBottom = footerTop + tallest;
  }

  const entranceTop =
    doc.entrance === undefined ? footerBottom : footerBottom + m.gaps.section;
  if (doc.entrance !== undefined) {
    items.push(
      text(
        doc.id,
        `${doc.id}#entrance`,
        'entrance',
        rect(m.canvas.marginX, entranceTop, innerWidth, m.type.line),
        doc.entrance,
        'ink',
        'center',
        m.type.small,
        PLAIN,
      ),
    );
  }

  const height = Math.max(
    m.canvas.minHeight,
    (doc.entrance === undefined ? footerBottom : entranceTop + m.type.line) + m.canvas.marginY,
  );

  const overridden = applyOverrides(items, doc.overrides, paths);

  return {
    width,
    height,
    nodes: overridden,
    wires: materialize(wires, overridden, m),
  };
}
