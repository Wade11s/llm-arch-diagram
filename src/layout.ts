import type {
  BoxTone,
  Detail,
  DetailBody,
  DiagramDoc,
  FlowNode,
  Metrics,
  MoE,
  Note,
  Operation,
  OperationRole,
  PlacedDiagram,
  PlacedNode,
  PlacedNodeKind,
  PlacedPart,
  Point,
  Rect,
  RichText,
  Stack,
  SwiGLU,
  TextWeight,
  Wire,
  WireKind,
} from './model.ts';
import { DEFAULT_METRICS } from './metrics.ts';
import { measureRichText, widthOf } from './text-width.ts';

const PLAIN: TextWeight = 400;
const STRONG: TextWeight = 700;

/** Horizontal slack a box keeps beyond its measured text. */
const WIDTH_SLACK = 8;

/** Padding above the first child inside a detail body panel. */
const BODY_PAD = 42;

/** Vertical rhythm inside a detail body. */
const ROW_GAP = 84;

/**
 * One row of the role table: the natural width band, the row height, the fill,
 * and the type size a main-column box gets from its semantic role.
 */
interface RoleStyle {
  readonly size: number;
  readonly weight: TextWeight;
  readonly height: number;
  readonly minWidth: number;
  readonly inset: number;
  readonly tone: BoxTone;
  readonly expert: boolean;
}

const ROLES: Readonly<Record<OperationRole, RoleStyle>> = {
  io: { size: -2, weight: PLAIN, height: 63, minWidth: 255, inset: 24, tone: 'plain', expert: false },
  embedding: { size: 1, weight: PLAIN, height: 68, minWidth: 385, inset: 0, tone: 'plain', expert: false },
  norm: { size: 0, weight: PLAIN, height: 65, minWidth: 254, inset: 0, tone: 'plain', expert: false },
  attention: { size: 0, weight: PLAIN, height: 130, minWidth: 350, inset: 0, tone: 'dark', expert: false },
  ffn: { size: 0, weight: PLAIN, height: 63, minWidth: 254, inset: 20, tone: 'muted', expert: false },
  moe: { size: -2, weight: PLAIN, height: 61, minWidth: 254, inset: 20, tone: 'muted', expert: false },
  router: { size: -4, weight: PLAIN, height: 66, minWidth: 148, inset: 18, tone: 'accent', expert: true },
  expert: { size: -5, weight: PLAIN, height: 60, minWidth: 252, inset: 18, tone: 'muted', expert: true },
  output: { size: 0, weight: PLAIN, height: 63, minWidth: 255, inset: 0, tone: 'plain', expert: false },
  generic: { size: -2, weight: PLAIN, height: 65, minWidth: 255, inset: 24, tone: 'plain', expert: false },
  side: { size: 0, weight: PLAIN, height: 65, minWidth: 225, inset: 0, tone: 'plain', expert: false },
};

function rect(x: number, y: number, width: number, height: number): Rect {
  return { x, y, width, height };
}

function left(area: Rect): number {
  return area.x;
}

function right(area: Rect): number {
  return area.x + area.width;
}

function bottom(area: Rect): number {
  return area.y + area.height;
}

/** The flow axis of a rectangle. Placement keeps every rect centred here. */
function axisOf(area: Rect): number {
  return area.x + (area.width >> 1);
}

function point(x: number, y: number): Point {
  return { x: Math.round(x), y: Math.round(y) };
}

function crosses(first: Rect, second: Rect): boolean {
  return (
    Math.max(first.x, second.x) < Math.min(right(first), right(second)) &&
    Math.max(first.y, second.y) < Math.min(bottom(first), bottom(second))
  );
}

function union(first: Rect, second: Rect): Rect {
  const x = Math.min(first.x, second.x);
  const y = Math.min(first.y, second.y);
  return rect(
    x,
    y,
    Math.max(right(first), right(second)) - x,
    Math.max(bottom(first), bottom(second)) - y,
  );
}

/** One placed flow node and the two points the vertical flow connects. */
interface Item {
  readonly id: string;
  readonly head: Point;
  readonly tail: Point;
  readonly rect: Rect;
  readonly open?: ResidualRecord;
}

/** The flow a list of siblings exposes to its parent. */
type ListItem = Item;

/** A residual waiting for the connector it taps and the lane it drives into. */
interface ResidualRecord {
  readonly id: string;
  readonly key: string;
  readonly sum: Rect;
  readonly tail: Point;
  laneX?: number;
  /** The lowest visible edge of the structure this residual belongs to. */
  floor?: number;
  connectorY?: number;
}

/**
 * Place a document.
 *
 * The main axis is fixed by the visual grammar, so the main column, the title,
 * and the entrance share one vertical reference while the details fill the right
 * band. Every size is content derived: a box measures its text, a panel measures
 * its children, and a note measures its own lines.
 */
export function layoutDiagram(doc: DiagramDoc, metrics: Metrics = DEFAULT_METRICS): PlacedDiagram {
  return new Scene(doc, metrics).build();
}

class Scene {
  private readonly doc: DiagramDoc;
  private readonly m: Metrics;
  private readonly nodes: PlacedNode[] = [];
  private readonly wires: Wire[] = [];
  private readonly byKey = new Map<string, PlacedNode>();
  private readonly outside: (Rect | undefined)[] = [];
  private readonly residuals: ResidualRecord[] = [];
  private readonly solids: Rect[] = [];
  private readonly noteRects: Rect[] = [];
  private readonly sides = new Set<string>();
  private readonly axis: number;

  constructor(doc: DiagramDoc, metrics: Metrics) {
    this.doc = doc;
    this.m = metrics;
    this.axis = metrics.canvas.axis;
  }

  build(): PlacedDiagram {
    const title = this.placeTitle();
    const top = Math.max(this.m.canvas.top, bottom(title) + this.m.gaps.band);
    const main = this.placeList(this.doc.main, top, 'main', undefined);
    const first = this.doc.main[0];
    this.wire(first.id, `${this.doc.id}#output`, 'flow', [
      main.head,
      point(this.axis, top - 70),
    ]);
    this.placeEntrance(main);
    this.placeDetails(top);
    this.placeNotes();
    this.finishResiduals();

    const content = this.nodes.reduce((max, node) => Math.max(max, bottom(node.rect)), 0);
    return {
      width: this.m.canvas.width,
      height: Math.max(content + this.m.canvas.bottom, this.m.canvas.top * 2),
      nodes: this.nodes,
      wires: this.wires,
    };
  }

  // ---------------------------------------------------------------- primitives

  private add(
    id: string,
    key: string,
    path: string,
    kind: PlacedNodeKind,
    area: Rect,
    part: PlacedPart,
    container?: Rect,
  ): PlacedNode {
    const node: PlacedNode = {
      key,
      id: id as PlacedNode['id'],
      path,
      kind,
      rect: area,
      part,
    };
    this.nodes.push(node);
    this.byKey.set(key, node);
    this.outside.push(container);
    if (part.paint !== 'none' && part.paint !== 'note') {
      this.solids.push(area);
    }
    if (part.paint === 'note') {
      this.noteRects.push(area);
    }
    return node;
  }

  private wire(
    from: string,
    to: string,
    kind: WireKind,
    points: readonly Point[],
    accent = false,
    arrow = true,
  ): void {
    this.wires.push({
      from,
      to,
      kind,
      points: points.map((entry) => point(entry.x, entry.y)),
      ...(accent ? { accent: true } : {}),
      ...(arrow ? {} : { arrow: false as const }),
    });
  }

  private rectOf(key: string): Rect | undefined {
    return this.byKey.get(key)?.rect;
  }

  /** The outermost panel around a placed key, or its own rectangle. */
  private outsideOf(key: string): Rect {
    const index = this.nodes.findIndex((node) => node.key === key);
    const own = index >= 0 ? this.nodes[index]?.rect : undefined;
    if (own === undefined) {
      throw new Error(`atlas-diagram: no placed node for ${key}`);
    }
    return (index >= 0 ? this.outside[index] : undefined) ?? own;
  }

  // -------------------------------------------------------------------- title

  private placeTitle(): Rect {
    const measured = measureRichText(this.doc.title, this.m.type.title, STRONG);
    const width = Math.max(...measured.lines) + WIDTH_SLACK * 4;
    const height = measured.count * this.m.type.titleLine;
    const area = rect(
      this.axis - (width >> 1),
      Math.max(0, this.m.canvas.top - this.m.gaps.band - height),
      width,
      height,
    );
    this.add(
      this.doc.id,
      `${this.doc.id}#title`,
      'title',
      'decoration',
      area,
      {
        paint: 'text',
        runs: this.doc.title,
        tone: 'title',
        align: 'center',
        fontSize: this.m.type.title,
        weight: STRONG,
        lineHeight: this.m.type.titleLine,
      },
    );
    return area;
  }

  // --------------------------------------------------------------- main column

  private placeList(
    children: readonly FlowNode[],
    top: number,
    path: string,
    container: Rect | undefined,
  ): ListItem {
    let cursor = top;
    let previous: { item: Item; node: FlowNode } | undefined;
    let first: Item | undefined;
    let last: Item | undefined;

    for (const [index, child] of children.entries()) {
      if (previous !== undefined) {
        cursor = bottom(previous.item.rect) + gapBetween(previous.node, child, this.m);
      }
      const item = this.placeFlow(child, cursor, `${path}[${index}]`, container);
      if (previous !== undefined) {
        this.wire(child.id, previous.node.id, 'flow', [item.head, previous.item.tail]);
        this.closeResidual(previous.item.open, item.head);
      }
      first ??= item;
      previous = { item, node: child };
      last = item;
    }

    if (first === undefined || last === undefined) {
      throw new Error('atlas-diagram: a flow list is never empty');
    }

    return {
      ...last,
      head: first.head,
      rect: last.rect,
    };
  }

  private placeFlow(
    node: FlowNode,
    top: number,
    path: string,
    container: Rect | undefined,
  ): Item {
    switch (node.kind) {
      case 'operation':
        return this.placeOperation(node, top, path, container);
      case 'residual':
        return this.placeResidual(node, top, path, container);
      case 'stack':
        return this.placeStack(node, top, path, container);
      default: {
        const _exhaustive: never = node;
        return _exhaustive;
      }
    }
  }

  private placeOperation(
    node: Operation,
    top: number,
    path: string,
    container: Rect | undefined,
  ): Item {
    const area = this.operationRect(node, top);
    this.add(node.id, node.id, path, 'operation', area, this.boxPart(node.label, node.role), container);

    if (node.side !== undefined) {
      const sideArea = this.sideRect(node.side.label, area);
      this.add(
        node.side.id,
        node.side.id,
        `${path}.side`,
        'operation',
        sideArea,
        this.sidePart(node.side.label),
        container,
      );
      this.sides.add(node.side.id);
      const lane = area.y + (area.height >> 1);
      this.wire(node.side.id, node.id, 'side', [
        point(right(sideArea), lane),
        point(left(area), lane),
      ]);
    }

    const x = axisOf(area);
    return {
      id: node.id,
      head: point(x, area.y),
      tail: point(x, bottom(area)),
      rect: area,
    };
  }

  private operationRect(node: Operation, top: number): Rect {
    const width = this.boxWidth(node.label, node.role);
    const measured = measureRichText(node.label, this.fontSize(node.role), ROLES[node.role].weight);
    const height =
      node.role === 'attention'
        ? measured.count * this.m.node.attentionLine + this.m.node.attentionPad
        : ROLES[node.role].height + Math.max(0, measured.count - 1) * this.m.type.line;
    return rect(this.axis - (width >> 1), top, width, height);
  }

  private sideRect(label: RichText, anchor: Rect): Rect {
    const width = this.boxWidth(label, 'side');
    const height = ROLES.side.height;
    return rect(
      left(anchor) - this.m.gaps.side - width,
      anchor.y + ((anchor.height - height) >> 1),
      width,
      height,
    );
  }

  private fontSize(role: OperationRole): number {
    return this.m.type.node + ROLES[role].size;
  }

  private boxWidth(label: RichText, role: OperationRole): number {
    const style = ROLES[role];
    const measured = measureRichText(label, this.fontSize(role), style.weight);
    const widest = Math.max(...measured.lines);
    return Math.max(
      style.minWidth,
      widest + 2 * (style.inset + this.m.panel.border) + WIDTH_SLACK,
    );
  }

  private boxPart(label: RichText, role: OperationRole): PlacedPart {
    const style = ROLES[role];
    return {
      paint: 'box',
      tone: style.tone,
      align: 'center',
      runs: label,
      fontSize: this.fontSize(role),
      weight: style.weight,
      inset: style.inset,
      radius: style.expert ? this.m.panel.radius.expert : this.m.panel.radius.node,
    };
  }

  private sidePart(label: RichText): PlacedPart {
    return {
      paint: 'box',
      tone: ROLES.side.tone,
      align: 'center',
      runs: label,
      fontSize: this.fontSize('side'),
      weight: PLAIN,
      inset: ROLES.side.inset,
      radius: this.m.panel.radius.node,
    };
  }

  private placeResidual(
    node: Extract<FlowNode, { kind: 'residual' }>,
    top: number,
    path: string,
    container: Rect | undefined,
  ): Item {
    const size = this.m.node.operator;
    const sum = rect(this.axis - (size >> 1), top, size, size);
    const sumKey = `${node.id}#plus`;
    this.add(node.id, sumKey, `${path}.plus`, 'residual', sum, {
      paint: 'operator',
      operator: 'add',
      fontSize: this.m.type.node + 10,
    }, container);

    let cursor = bottom(sum) + this.m.gaps.flow;
    let previousKey = sumKey;
    let previousArea = sum;
    let last: Rect = sum;

    for (const [index, child] of node.children.entries()) {
      const item = this.placeOperation(child, cursor, `${path}.children[${index}]`, container);
      this.wire(child.id, previousKey, 'flow', [
        item.head,
        point(axisOf(previousArea), bottom(previousArea)),
      ]);
      previousKey = child.id;
      previousArea = item.rect;
      last = item.rect;
      cursor = bottom(item.rect) + this.m.gaps.flow;
    }

    const record: ResidualRecord = {
      id: node.id,
      key: sumKey,
      sum,
      tail: point(axisOf(last), bottom(last)),
    };
    this.residuals.push(record);

    return {
      id: node.id,
      head: point(axisOf(sum), sum.y),
      tail: record.tail,
      rect: union(sum, last),
      open: record,
    };
  }

  private placeStack(
    stack: Stack,
    top: number,
    path: string,
    container: Rect | undefined,
  ): Item {
    const childrenStart = this.nodes.length;
    const residualsStart = this.residuals.length;
    const children = this.placeList(
      stack.children,
      top + this.m.stack.padTop,
      `${path}.children`,
      container,
    );
    const childrenEnd = this.nodes.length;

    let half = 0;
    for (const node of this.nodes.slice(childrenStart, childrenEnd)) {
      if (this.sides.has(node.key) || node.kind === 'decoration') continue;
      half = Math.max(
        half,
        Math.abs(left(node.rect) - this.axis),
        Math.abs(right(node.rect) - this.axis),
      );
    }
    const inset = stack.tier === 'outer' ? this.m.stack.insetOuter : this.m.stack.insetInner;
    const panelHalf = Math.max(half + inset, inset + 120);
    const panel = rect(
      this.axis - panelHalf,
      top,
      panelHalf * 2,
      bottom(children.rect) + this.m.stack.padBottom - top,
    );

    this.add(
      stack.id,
      stack.id,
      path,
      'stack',
      panel,
      {
        paint: 'panel',
        fill: stack.tier === 'outer' ? 'outer' : 'repeat',
        stroke: 'ink',
        dashed: false,
        radius: stack.tier === 'outer' ? this.m.panel.radius.outer : this.m.panel.radius.repeat,
        width: this.m.panel.border,
      },
      container,
    );

    for (let index = childrenStart; index < this.nodes.length; index++) {
      this.outside[index] = panel;
    }
    for (const record of this.residuals.slice(residualsStart)) {
      record.laneX ??= right(panel) - this.m.lane.residual;
    }

    if (stack.repeat !== undefined) {
      this.placeRepeat(stack, panel, path);
    }

    if (children.open !== undefined) {
      children.open.floor = bottom(panel);
    }

    return {
      id: stack.id,
      head: children.head,
      tail: children.tail,
      rect: panel,
      ...(children.open !== undefined ? { open: children.open } : {}),
    };
  }

  private placeRepeat(stack: Stack, panel: Rect, path: string): void {
    const times = stack.repeat?.times ?? 0;
    const runs: RichText = [{ em: String(times) }, ' ×'];
    const measured = measureRichText(runs, this.m.type.count, STRONG);
    const countWidth = Math.max(...measured.lines) + 12;
    const countHeight = Math.round(this.m.type.count * 1.2);
    this.add(
      stack.id,
      `${stack.id}#count`,
      `${path}.repeat`,
      'decoration',
      rect(left(panel) - countWidth + 12, bottom(panel) - countHeight + 10, countWidth, countHeight),
      {
        paint: 'text',
        runs,
        tone: 'ink',
        align: 'start',
        fontSize: this.m.type.count,
        weight: STRONG,
        lineHeight: countHeight,
      },
    );
    this.add(
      stack.id,
      `${stack.id}#brace`,
      `${path}.brace`,
      'decoration',
      rect(left(panel) + 16, bottom(panel) - 128, 26, 116),
      { paint: 'brace' },
    );
  }

  // ------------------------------------------------------------------- details

  private placeDetails(top: number): void {
    let cursor = top;

    for (const [index, detail] of this.doc.details.entries()) {
      const path = `details[${index}]`;
      const size = this.bodySize(detail.body);
      const anchor = this.rectOf(detail.anchor);
      const top = this.doc.details.length === 1 && anchor !== undefined
        ? Math.max(cursor, Math.round(anchor.y + (anchor.height >> 1) - (size.height >> 1) - this.m.gaps.note))
        : cursor;
      const origin = rect(
        this.m.canvas.width - this.m.canvas.right - size.width,
        top,
        size.width,
        size.height,
      );
      const container: Rect = { ...origin };

      if (detail.body.kind === 'swiglu') {
        this.placeDetailTitle(detail, origin, path);
        this.placeSwiGLU(detail.body, origin, path, container);
      } else {
        this.placeMoE(detail, detail.body, origin, path, container);
      }

      this.add(detail.id, detail.id, path, 'detail', origin, {
        paint: 'panel',
        fill: detail.tone === 'accent' ? 'none' : 'detail',
        stroke: detail.tone === 'accent' ? 'accent' : 'ink',
        dashed: true,
        radius: this.m.panel.radius.detail,
        width: this.m.panel.border,
      });

      const below = this.doc.notes.filter(
        (note) => note.anchor === detail.id && note.position.startsWith('below'),
      );
      const reserved = below.reduce(
        (sum, note) => sum + this.noteSize(note).height + this.m.gaps.note,
        0,
      );
      cursor = bottom(origin) + this.m.gaps.detail + reserved;
    }

    for (const detail of this.doc.details) {
      const target = this.rectOf(detail.id);
      const source = this.rectOf(detail.anchor);
      if (target === undefined || source === undefined) continue;
      const points =
        target.y + (target.height >> 1) < source.y
          ? [point(source.x, source.y), point(target.x + 50, bottom(target))]
          : [
              point(right(source), source.y + (source.height >> 1)),
              point(target.x, target.y + (target.height >> 1)),
            ];
      this.wire(detail.anchor, detail.id, 'detail', points, detail.tone === 'accent');
    }
  }

  private placeDetailTitle(detail: Detail, origin: Rect, path: string): void {
    if (detail.title === undefined) return;
    const height = this.m.node.detailTitle;
    this.add(
      detail.id,
      `${detail.id}#title`,
      `${path}.title`,
      'decoration',
      rect(origin.x, origin.y - height - 6, origin.width, height),
      {
        paint: 'text',
        runs: detail.title ?? [],
        tone: 'ink',
        align: 'start',
        fontSize: this.m.type.node + 4,
        weight: STRONG,
        lineHeight: height,
      },
    );
  }

  private bodySize(body: DetailBody): { width: number; height: number } {
    if (body.kind === 'swiglu') {
      const pad = 38;
      const gap = 24;
      const part = this.partHeight();
      const leftWidth = Math.max(
        this.partWidth(body.input.label),
        this.partWidth(body.activation.label),
        this.partWidth(body.output.label),
      );
      const gateWidth = this.partWidth(body.gate.label);
      return {
        width: pad * 2 + leftWidth + gap + gateWidth,
        height: BODY_PAD * 2 + 3 * part + 2 * ROW_GAP,
      };
    }
    const pad = 18;
    const gap = 112;
    const expert = Math.max(
      252,
      this.partWidth(body.shared.label),
      this.partWidth(body.routed.label),
    );
    return { width: pad * 2 + expert * 2 + gap, height: MOE_ROUTER_Y + ROLES.router.height + 128 };
  }

  private partHeight(): number {
    return 66;
  }

  private partWidth(label: RichText, minimum = 200): number {
    const measured = measureRichText(label, this.m.type.node - 4, PLAIN);
    return Math.max(minimum, Math.max(...measured.lines) + 2 * (20 + this.m.panel.border) + WIDTH_SLACK);
  }

  private partPart(label: RichText, tone: BoxTone, expert = false): PlacedPart {
    return {
      paint: 'box',
      tone,
      align: 'center',
      runs: label,
      fontSize: this.m.type.node - 4,
      weight: PLAIN,
      inset: expert ? 18 : 20,
      radius: expert ? this.m.panel.radius.expert : this.m.panel.radius.node,
    };
  }

  private placeSwiGLU(
    body: SwiGLU,
    origin: Rect,
    path: string,
    container: Rect,
  ): void {
    const pad = 38;
    const rowH = this.partHeight();
    const leftWidth = Math.max(
      this.partWidth(body.input.label),
      this.partWidth(body.activation.label),
      this.partWidth(body.output.label),
    );
    const gateWidth = this.partWidth(body.gate.label);
    const leftX = origin.x + pad;
    const gateX = leftX + leftWidth + 24;

    const topRow = origin.y + BODY_PAD;
    const middleRow = topRow + rowH + ROW_GAP;
    const bottomRow = middleRow + rowH + ROW_GAP;

    const output = rect(leftX, topRow, leftWidth, rowH);
    const activation = rect(leftX, middleRow, leftWidth, rowH);
    const input = rect(leftX, bottomRow, leftWidth, rowH);
    const gate = rect(gateX, middleRow, gateWidth, rowH);

    this.add(body.output.id, body.output.id, `${path}.body.output`, 'operation', output,
      this.partPart(body.output.label, 'plain'), container);
    this.add(body.activation.id, body.activation.id, `${path}.body.activation`, 'operation',
      activation, this.partPart(body.activation.label, 'plain'), container);
    this.add(body.input.id, body.input.id, `${path}.body.input`, 'operation', input,
      this.partPart(body.input.label, 'plain'), container);
    this.add(body.gate.id, body.gate.id, `${path}.body.gate`, 'operation', gate,
      this.partPart(body.gate.label, 'plain'), container);

    const size = this.m.node.multiply;
    const multiply = rect(
      leftX + leftWidth - (size >> 1),
      topRow + rowH + ((ROW_GAP - size) >> 1),
      size,
      size,
    );
    this.add(body.id, `${body.id}#multiply`, `${path}.body.multiply`, 'decoration', multiply, {
      paint: 'operator',
      operator: 'multiply',
      fontSize: this.m.type.node,
    }, container);

    this.wire(body.input.id, body.activation.id, 'flow', [
      point(axisOf(input), input.y),
      point(axisOf(activation), bottom(activation)),
    ]);
    this.wire(body.activation.id, body.output.id, 'flow', [
      point(axisOf(activation), activation.y),
      point(axisOf(output), bottom(output)),
    ]);
    const join = multiply.y + (multiply.height >> 1);
    this.wire(
      body.gate.id,
      `${body.id}#multiply`,
      'flow',
      [point(axisOf(gate), gate.y), point(axisOf(gate), join), point(right(multiply), join)],
      false,
      false,
    );
    this.wire(
      `${body.id}#multiply`,
      body.activation.id,
      'flow',
      [point(left(multiply), join), point(axisOf(activation), join)],
      false,
      false,
    );
  }

  private placeMoE(
    detail: Detail,
    body: MoE,
    origin: Rect,
    path: string,
    container: Rect,
  ): void {
    const pad = 18;
    const expertWidth = Math.max(
      252,
      this.partWidth(body.shared.label),
      this.partWidth(body.routed.label),
    );
    const expertHeight = ROLES.expert.height;
    const sumSize = this.m.node.operator;
    const centerX = origin.x + (origin.width >> 1);

    const sum = rect(centerX - (sumSize >> 1), origin.y + 100, sumSize, sumSize);
    const shared = rect(origin.x + pad, origin.y + MOE_EXPERT_Y, expertWidth, expertHeight);
    const routed = rect(right(shared) + 112, origin.y + MOE_EXPERT_Y, expertWidth, expertHeight);
    const routerWidth = this.partWidth(body.router.label, 148);
    const router = rect(
      centerX - (routerWidth >> 1),
      origin.y + MOE_ROUTER_Y,
      routerWidth,
      ROLES.router.height,
    );

    this.add(body.id, `${body.id}#sum`, `${path}.body.sum`, 'decoration', sum, {
      paint: 'operator',
      operator: 'add',
      fontSize: this.m.type.node + 10,
    }, container);
    this.add(body.router.id, body.router.id, `${path}.body.router`, 'operation', router,
      this.partPart(body.router.label, 'accent', true), container);

    for (const [key, expert, box] of [
      ['shared', body.shared, shared],
      ['routed', body.routed, routed],
    ] as const) {
      this.add(expert.id, expert.id, `${path}.body.${key}`, 'operation', box,
        this.partPart(expert.label, 'muted', true), container);
      const badgeWidth = Math.max(
        this.m.node.badgeWidth,
        widthOf(expert.badge, this.m.type.badge, STRONG) + 14,
      );
      this.add(expert.id, `${expert.id}#badge`, `${path}.body.${key}.badge`, 'decoration',
        rect(
          right(box) - badgeWidth,
          bottom(box) - this.m.gaps.badge,
          badgeWidth,
          this.m.node.badgeHeight,
        ),
        {
          paint: 'badge',
          text: expert.badge,
          tone: key === 'shared' ? 'ink' : 'accent',
          fontSize: this.m.type.badge,
          weight: STRONG,
        },
        container,
      );
      this.wire(body.router.id, expert.id, 'flow', [
        point(axisOf(router), router.y),
        point(axisOf(box), bottom(box)),
      ]);
      this.wire(expert.id, `${body.id}#sum`, 'flow', [
        point(axisOf(box), box.y),
        point(axisOf(sum), bottom(sum)),
      ]);
    }

    const dots = this.m.node.ellipsis;
    this.add(body.id, `${body.id}#ellipsis`, `${path}.body.ellipsis`, 'decoration',
      rect(centerX - (dots.width >> 1), shared.y + expertHeight + 50, dots.width, dots.dot),
      { paint: 'ellipsis', dot: dots.dot, gap: dots.gap },
      container,
    );
    this.wire(`${body.id}#sum`, `${body.id}#output`, 'flow', [
      point(axisOf(sum), sum.y),
      point(axisOf(sum), sum.y - 70),
    ]);
    this.wire(`${body.id}#input`, body.router.id, 'flow', [
      point(axisOf(router), bottom(router) + 70),
      point(axisOf(router), bottom(router)),
    ]);

    if (detail.title !== undefined) {
      const width = Math.min(origin.width - 40, 480);
      const height = this.m.node.detailTitle;
      this.add(detail.id, `${detail.id}#title`, `${path}.title`, 'decoration',
        rect(right(origin) - 20 - width, origin.y + 40, width, height),
        {
          paint: 'text',
          runs: detail.title,
          tone: 'ink',
          align: 'end',
          fontSize: this.m.type.node + 4,
          weight: STRONG,
          lineHeight: height,
        },
        container,
      );
    }
  }

  // --------------------------------------------------------------------- notes

  /**
   * Measure a note. Text keeps its own lines; a bulleted list is wrapped to a
   * column so a long resource list stays under its panel instead of running off
   * the canvas. Wrapping happens here, not in CSS, so the check and the paint
   * read the same line breaks.
   */
  private noteSize(note: Note): NoteBox {
    const cap = note.bullets === undefined ? undefined : NOTE_COLUMN;
    const text =
      note.text === undefined
        ? undefined
        : wrap(note.text, this.m.type.note, STRONG, cap);
    const bullets = (note.bullets ?? []).map((bullet) =>
      wrap(['• ', ...bullet], this.m.type.bullet, PLAIN, cap),
    );
    const widths = [
      ...(text === undefined ? [] : text.widths),
      ...bullets.flatMap((bullet) => bullet.widths),
    ];
    const width = Math.max(...widths, 40) + 12;
    const textHeight = text === undefined ? 0 : text.count * this.m.type.line;
    const bulletHeight = bullets.reduce(
      (sum, bullet) => sum + bullet.count * this.m.type.line + 4,
      0,
    );
    return {
      width,
      height: textHeight + bulletHeight + 4,
      ...(text !== undefined ? { runs: text.text } : {}),
      bullets: bullets.map((bullet) => bullet.text),
    };
  }

  private placeNotes(): void {
    // A list under a detail panel keeps the space the band reserved for it;
    // every other note avoids the list instead of pushing it off the canvas.
    const detailIds = new Set(this.doc.details.map((detail) => detail.id as string));
    const rank = (note: Note): number =>
      note.position.startsWith('below') && detailIds.has(note.anchor) ? 0 : 1;
    const order = this.doc.notes
      .map((note, index) => ({ note, index }))
      .sort((a, b) => rank(a.note) - rank(b.note) || a.index - b.index);

    for (const { note, index } of order) {
      const size = this.noteSize(note);
      const anchor = this.rectOf(note.anchor);
      if (anchor === undefined) continue;
      const outside = this.outsideOf(note.anchor);
        const want = this.noteRect(note, size, anchor, outside);

      const within = (area: Rect): Rect => {
        const limit = this.m.canvas.width - this.m.canvas.right - area.width;
        return rect(
          Math.round(Math.max(this.m.canvas.left, Math.min(area.x, limit))),
          Math.max(0, area.y),
          area.width,
          area.height,
        );
      };

      const placed = this.avoid(within(want), within, note.position.startsWith('above'));
      this.add(note.id, note.id, `notes[${index}]`, 'note', placed, {
        paint: 'note',
        ...(size.runs !== undefined ? { runs: size.runs } : {}),
        bullets: size.bullets,
        fontSize: this.m.type.note,
        weight: STRONG,
        lineHeight: this.m.type.line,
      });
      this.noteLeader(note.anchor, note.id, anchor, placed);
    }
  }

  private noteRect(
    note: Note,
    size: { width: number; height: number },
    anchor: Rect,
    outside: Rect,
  ): Rect {
    const gap = this.m.gaps.note;
    const above = Math.round(anchor.y - this.m.gaps.band - size.height);
    const rightX = Math.round(right(outside) + gap);
    const leftX = Math.round(outside.x - gap - size.width);
    const belowY = Math.round(Math.max(bottom(anchor), bottom(outside)) + gap);
    const anchorRight = Math.round(right(anchor) + gap);
    const anchorLeft = Math.round(anchor.x - gap - size.width);

    switch (note.position) {
      case 'right':
        return rect(rightX, Math.round(bottom(anchor) + gap), size.width, size.height);
      case 'left':
        return rect(leftX, Math.round(bottom(anchor) + gap), size.width, size.height);
      case 'above-left':
        return rect(anchorLeft, above, size.width, size.height);
      case 'above':
        return rect(this.aligned(note, anchor, size.width), above, size.width, size.height);
      case 'above-right':
        return rect(note.align === 'end' ? rightX : anchorRight, above, size.width, size.height);
      case 'below-left':
        return rect(anchorLeft, belowY, size.width, size.height);
      case 'below':
        return rect(this.aligned(note, anchor, size.width), belowY, size.width, size.height);
      case 'below-right':
        return rect(note.align === 'end' ? Math.round(right(anchor) - size.width) : anchorRight, belowY, size.width, size.height);
      default: {
        const _exhaustive: never = note.position;
        return _exhaustive;
      }
    }
  }

  private aligned(note: Note, anchor: Rect, width: number): number {
    switch (note.align) {
      case 'end':
        return Math.round(right(anchor) - width);
      case 'start':
        return Math.round(anchor.x);
      default:
        return Math.round(anchor.x + (anchor.width >> 1) - (width >> 1));
    }
  }

  /** Push a note clear of earlier notes and of painted panels and boxes. */
  private avoid(candidate: Rect, within: (area: Rect) => Rect, upward: boolean): Rect {
    let area = candidate;
    for (let attempt = 0; attempt < 12; attempt++) {
      const blockers = [...this.noteRects, ...this.solids].filter((other) =>
        crosses(area, other),
      );
      if (blockers.length === 0) return area;
      area = within({
        ...area,
        y: upward
          ? Math.round(Math.min(...blockers.map((other) => other.y)) - this.m.gaps.note - area.height)
          : Math.round(Math.max(...blockers.map(bottom)) + this.m.gaps.note),
      });
    }
    return area;
  }

  private noteLeader(anchorKey: string, noteKey: string, anchor: Rect, note: Rect): void {
    const noteCx = note.x + (note.width >> 1);
    const noteCy = note.y + (note.height >> 1);
    const anchorCx = anchor.x + (anchor.width >> 1);
    const anchorCy = anchor.y + (anchor.height >> 1);
    const clamp = (value: number, low: number, high: number): number =>
      Math.max(low, Math.min(value, high));

    if (Math.abs(noteCx - anchorCx) >= Math.abs(noteCy - anchorCy)) {
      const east = noteCx >= anchorCx;
      this.wire(noteKey, anchorKey, 'note', [
        point(east ? note.x : right(note), clamp(anchorCy, note.y + 8, bottom(note) - 8)),
        point(east ? right(anchor) : left(anchor), anchorCy),
      ]);
      return;
    }
    const south = noteCy >= anchorCy;
    this.wire(noteKey, anchorKey, 'note', [
      point(clamp(anchorCx, note.x + 8, right(note) - 8), south ? note.y : bottom(note)),
      point(anchorCx, south ? bottom(anchor) : anchor.y),
    ]);
  }

  // ------------------------------------------------------------------ entrance

  private placeEntrance(main: ListItem): void {
    const entrance = this.doc.entrance;
    if (entrance === undefined) return;
    const measured = measureRichText(entrance, this.m.type.node + 4, PLAIN);
    const width = Math.max(...measured.lines) + 24;
    const area = rect(
      this.axis - (width >> 1),
      bottom(main.rect) + this.m.gaps.entrance,
      width,
      measured.count * this.m.type.line + 4,
    );
    this.add(this.doc.id, `${this.doc.id}#entrance`, 'entrance', 'decoration', area, {
      paint: 'text',
      runs: entrance,
      tone: 'ink',
      align: 'center',
      fontSize: this.m.type.node + 4,
      weight: PLAIN,
      lineHeight: this.m.type.line,
    });
    this.closeResidual(main.open, { x: this.axis, y: area.y });
    this.wire(`${this.doc.id}#entrance`, main.id, 'flow', [
      point(this.axis, area.y),
      point(this.axis, main.tail.y),
    ]);
  }

  // ------------------------------------------------------------------ residual

  private closeResidual(record: ResidualRecord | undefined, next: Point): void {
    if (record === undefined) return;
    const from = record.tail.y;
    const to = record.floor === undefined ? next.y : Math.min(next.y, record.floor);
    record.connectorY = Math.round((from + Math.max(from, to)) / 2);
  }

  private finishResiduals(): void {
    for (const record of this.residuals) {
      const laneX = record.laneX ?? this.axis + this.m.stack.insetInner - this.m.lane.residual;
      const tapY = record.connectorY ?? record.tail.y;
      const sumCy = record.sum.y + (record.sum.height >> 1);
      this.wire(record.id, record.key, 'residual', [
        point(axisOf(record.sum), tapY),
        point(laneX, tapY),
        point(laneX, sumCy),
        point(right(record.sum), sumCy),
      ]);
    }
  }
}

/** The router row inside a MoE body, measured from the panel top. */
const MOE_EXPERT_Y = 270;
const MOE_ROUTER_Y = 504;

/** A measured note: its box, its wrapped text, and its wrapped bullets. */
interface NoteBox {
  readonly width: number;
  readonly height: number;
  readonly runs?: RichText;
  readonly bullets: readonly RichText[];
}

/** Widest a bulleted note column may grow before its lines wrap. */
const NOTE_COLUMN = 560;

/**
 * Wrap rich text to a pixel budget, keeping every run and every authored break.
 * Words are split on spaces; an emphasised run stays one atom.
 */
function wrap(
  runs: RichText,
  fontSize: number,
  weight: TextWeight,
  cap: number | undefined,
): { text: RichText; widths: number[]; count: number } {
  const atom = (text: string, strong: boolean): number =>
    widthOf(text, fontSize, strong ? STRONG : weight);
  const lines: RichText[] = [];
  let line: (string | { readonly em: string } | { readonly br: true })[] = [];
  let width = 0;
  const widths: number[] = [];

  const finish = (): void => {
    let last = line[line.length - 1];
    while (typeof last === 'string' && last.trim() === '' && line.length > 1) {
      line.pop();
      last = line[line.length - 1];
    }
    widths.push(width);
    lines.push(line);
    line = [];
    width = 0;
  };

  for (const run of runs) {
    if (typeof run !== 'string') {
      if ('br' in run) {
        finish();
        continue;
      }
      const measured = atom(run.em, true);
      if (cap !== undefined && width + measured > cap && line.length > 0) finish();
      line.push(run);
      width += measured;
      continue;
    }
    for (const word of run.match(/\s+|\S+/g) ?? []) {
      const measured = atom(word, false);
      if (word.trim() === '') {
        if (line.length > 0) {
          line.push(word);
          width += measured;
        }
        continue;
      }
      if (cap !== undefined && width + measured > cap && line.length > 0) finish();
      line.push(word);
      width += measured;
    }
  }
  if (line.length > 0 || lines.length === 0) finish();

  const text: RichText = lines.flatMap((content, index) =>
    index === 0 ? content : [{ br: true } as const, ...content],
  );
  return { text, widths, count: lines.length };
}

/** Vertical space between two siblings, by what the upper one hangs below it. */
function gapBetween(upper: FlowNode, lower: FlowNode, m: Metrics): number {
  if (upper.kind === 'stack' && upper.repeat !== undefined) return m.gaps.repeat;
  if (upper.kind === 'stack' || lower.kind === 'stack') return m.gaps.panel;
  if (upper.kind === 'residual' || lower.kind === 'residual') return m.gaps.block;
  return m.gaps.flow;
}
