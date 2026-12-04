import type {
  Connection,
  Detail,
  DiagramDoc,
  FlowNode,
  MeasuredText,
  Metrics,
  MoE,
  Note,
  Operation,
  PlacedNode,
  ResolvedDiagram,
  PlacedNodeKind,
  Point,
  PortAnchor,
  PortDecl,
  PortDirection,
  PortIO,
  PortRef,
  Rect,
  ResolvedPort,
  RichText,
  Stack,
  SwiGLU,
  TextWeight,
  WireKind,
} from './model.ts';
import { DEFAULT_METRICS } from './metrics.ts';
import { measureRichText } from './text-width.ts';
import { COMPONENT_RULES } from './visual-rules.ts';
import { portKey, portRef, resolveConnections, resolvePorts } from './ports.ts';
import { paintBoundsOf } from './paint.ts';
import { anchorsOf } from './anchors.ts';
import {
  baseBadge,
  baseEllipsis,
  baseNone,
  baseNote,
  baseOperator,
  basePanel,
  baseText,
} from './base.ts';
import type { BaseComponent } from './base.ts';
import { operationPlacement, WIDTH_SLACK } from './composites/operation.ts';
import { detailBodySize, detailBox, detailDetours, measureDetailBody } from './composites/detail.ts';
import type { BodyMeasurement } from './composites/detail.ts';
import { swigluPlacement } from './composites/swiglu.ts';
import { moePlacement } from './composites/moe.ts';
import {
  avoidNote,
  horizontalNoteRoute,
  measureNote,
  noteRect,
  verticalNoteRoute,
} from './composites/note.ts';
import { repeatPlacements, stackPanel } from './composites/stack.ts';
import { residualTap } from './composites/residual.ts';
import type { ResidualRecord } from './composites/residual.ts';
import { centeredOrigin, snappedCenterOf } from './relations.ts';
import {
  axisOf,
  bottom,
  left,
  point,
  rect,
  right,
  routeIsClear,
  routesCross,
  union,
} from './geometry.ts';

const PLAIN: TextWeight = 400;
const STRONG: TextWeight = 700;

interface FlowItem {
  readonly id: string;
  readonly head: PortRef;
  readonly tail: PortRef;
  readonly rect: Rect;
  readonly open?: ResidualRecord;
}

/**
 * Place a document.
 *
 * The main axis is fixed by the visual grammar, so the main column, the title,
 * and the entrance share one vertical reference while the details fill the right
 * band. Every size is content derived: a box measures its text, a panel measures
 * its children, and a note measures its own lines.
 */
export function layoutDiagram(doc: DiagramDoc, metrics: Metrics = DEFAULT_METRICS): ResolvedDiagram {
  return new Scene(doc, metrics).build();
}

class Scene {
  private readonly doc: DiagramDoc;
  private readonly m: Metrics;
  private readonly nodes: PlacedNode[] = [];
  private readonly connections: Connection[] = [];
  private readonly portDeclarations: PortDecl[] = [];
  private readonly portPaths = new Map<string, string>();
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

  build(): ResolvedDiagram {
    this.add(this.doc.id, this.doc.id, '', 'decoration', rect(0, 0, 0, 0), baseNone());
    const title = this.placeTitle();
    const top = Math.max(this.m.canvas.top, bottom(title) + this.m.gaps.band);
    const main = this.placeList(this.doc.main, top, 'main', undefined);
    const documentOutput = this.declarePort(
      this.doc.id,
      'output',
      'main',
      { kind: 'point', at: { x: this.axis, y: top - 70 } },
      'none',
      'in',
    );
    this.connect(main.head, documentOutput, 'flow');
    this.placeEntrance(main);
    this.placeDetails(top);
    this.placeNotes();
    this.finishResiduals();

    const resolvedPorts = resolvePorts(this.portDeclarations, this.nodes);
    this.detourDetailLeaders(resolvedPorts.ports);
    const resolvedConnections = resolveConnections(
      this.connections,
      resolvedPorts.ports,
      this.m.panel.border,
    );
    const content = this.nodes.reduce((max, node) => Math.max(max, bottom(node.rect)), 0);
    return {
      width: this.m.canvas.width,
      height: Math.max(content + this.m.canvas.bottom, this.m.canvas.top * 2),
      nodes: this.nodes,
      wires: resolvedConnections.wires,
      ports: resolvedPorts.ports,
      connections: this.connections,
      diagnostics: [...resolvedPorts.diagnostics, ...resolvedConnections.diagnostics],
    };
  }

  private add(
    id: string,
    key: string,
    path: string,
    kind: PlacedNodeKind,
    area: Rect,
    component: BaseComponent,
    container?: Rect,
  ): PlacedNode {
    const part = component.part;
    const paint = paintBoundsOf(part, area);
    const transform = { x: container?.x ?? 0, y: container?.y ?? 0 };
    const localRect = container === undefined
      ? area
      : rect(area.x - container.x, area.y - container.y, area.width, area.height);
    const node: PlacedNode = {
      key,
      id: id as PlacedNode['id'],
      path,
      kind,
      rect: area,
      intrinsic: component.intrinsic,
      localRect,
      transform,
      paintRect: paint,
      anchors: anchorsOf(part, area, paint),
      part,
    };
    this.nodes.push(node);
    this.byKey.set(key, node);
    this.outside.push(container);
    if (part.paint !== 'none' && part.paint !== 'note') {
      this.solids.push(paint);
    }
    if (part.paint === 'note') {
      this.noteRects.push(area);
    }
    return node;
  }

  private declarePort(
    owner: string,
    name: string,
    path: string,
    anchor: PortAnchor,
    direction: PortDirection,
    io: PortIO,
    kinds: readonly WireKind[] = ['flow'],
    precision?: 'floor' | 'round',
    marker?: 'never',
  ): PortRef {
    const ref = portRef(owner, name);
    this.portDeclarations.push({
      ref,
      path,
      anchor,
      direction,
      io,
      kinds,
      ...(precision === undefined ? {} : { precision }),
      ...(marker === undefined ? {} : { marker }),
    });
    this.portPaths.set(portKey(ref), path);
    return ref;
  }

  private flowPorts(owner: string, path: string): { readonly out: PortRef; readonly in: PortRef } {
    return {
      out: this.declarePort(owner, 'flow.out', path, { kind: 'edge', edge: 'top' }, 'up', 'out', ['flow'], 'floor'),
      in: this.declarePort(owner, 'flow.in', path, { kind: 'edge', edge: 'bottom' }, 'down', 'in', ['flow'], 'floor'),
    };
  }

  private connect(
    from: PortRef,
    to: PortRef,
    kind: WireKind,
    via: readonly Point[] = [],
    accent = false,
    arrow = true,
    shared = false,
  ): void {
    this.connections.push({
      from,
      to,
      kind,
      path: this.portPaths.get(portKey(from)) ?? `connections[${this.connections.length}]`,
      via,
      ...(accent ? { accent: true } : {}),
      ...(arrow ? {} : { arrow: false as const }),
      ...(shared ? { shared: true } : {}),
    });
  }

  private rectOf(key: string): Rect | undefined {
    return this.byKey.get(key)?.rect;
  }

    private outsideOf(key: string): Rect {
    const index = this.nodes.findIndex((node) => node.key === key);
    const own = index >= 0 ? this.nodes[index]?.rect : undefined;
    if (own === undefined) {
      throw new Error(`llm-arch-diagram: no placed node for ${key}`);
    }
    return (index >= 0 ? this.outside[index] : undefined) ?? own;
  }

  private textPart(
    runs: RichText,
    tone: 'ink' | 'muted' | 'accent' | 'title',
    align: 'start' | 'center' | 'end',
    fontSize: number,
    weight: TextWeight,
    lineHeight: number,
    measurement = measureRichText(runs, fontSize, weight, lineHeight),
  ): BaseComponent {
    return baseText({ runs, tone, align, fontSize, weight, lineHeight, measurement });
  }

  private operatorPart(
    operator: 'add' | 'multiply',
    size: number,
    fontSize: number,
  ): BaseComponent {
    return baseOperator(operator, size, fontSize);
  }

  private placeTitle(): Rect {
    const measured = measureRichText(this.doc.title, this.m.type.title, STRONG, this.m.type.titleLine);
    const width = Math.max(...measured.lines) + WIDTH_SLACK * 4;
    const height = measured.count * this.m.type.titleLine;
    const area = rect(
      centeredOrigin(this.axis, width),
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
      this.textPart(
        this.doc.title,
        'title',
        'center',
        this.m.type.title,
        STRONG,
        this.m.type.titleLine,
        measured,
      ),
    );
    return area;
  }

  private placeList(
    children: readonly FlowNode[],
    top: number,
    path: string,
    container: Rect | undefined,
  ): FlowItem {
    let cursor = top;
    let previous: { item: FlowItem; node: FlowNode } | undefined;
    let first: FlowItem | undefined;
    let last: FlowItem | undefined;

    for (const [index, child] of children.entries()) {
      if (previous !== undefined) {
        cursor = bottom(previous.item.rect) + gapBetween(previous.node, child, this.m);
      }
      const item = this.placeFlow(child, cursor, `${path}[${index}]`, container);
      if (previous !== undefined) {
        this.connect(item.head, previous.item.tail, 'flow');
        this.closeResidual(previous.item.open, item.head);
      }
      first ??= item;
      previous = { item, node: child };
      last = item;
    }

    if (first === undefined || last === undefined) {
      throw new Error('llm-arch-diagram: a flow list is never empty');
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
  ): FlowItem {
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
  ): FlowItem {
    const placement = operationPlacement(node, top, this.axis, this.m);
    const area = placement.area;
    this.add(
      node.id,
      node.id,
      path,
      'operation',
      area,
      placement.component,
      container,
    );
    const flow = this.flowPorts(node.id, path);

    if (placement.side !== undefined && node.side !== undefined) {
      const sideArea = placement.side.area;
      this.add(
        node.side.id,
        node.side.id,
        `${path}.side`,
        'operation',
        sideArea,
        placement.side.component,
        container,
      );
      this.sides.add(node.side.id);
      const sideOut = this.declarePort(
        node.side.id,
        'side.out',
        `${path}.side`,
        { kind: 'edge', edge: 'right' },
        'right',
        'out',
        ['side'],
      );
      const sideIn = this.declarePort(
        node.id,
        'side.in',
        path,
        { kind: 'edge', edge: 'left' },
        'left',
        'in',
        ['side'],
      );
      this.connect(sideOut, sideIn, 'side');
    }

    return {
      id: node.id,
      head: flow.out,
      tail: flow.in,
      rect: area,
    };
  }

  private placeResidual(
    node: Extract<FlowNode, { kind: 'residual' }>,
    top: number,
    path: string,
    container: Rect | undefined,
  ): FlowItem {
    const size = this.m.node.operator;
    const sum = rect(centeredOrigin(this.axis, size), top, size, size);
    const sumKey = `${node.id}#plus`;
    this.add(
      node.id,
      sumKey,
      `${path}.plus`,
      'residual',
      sum,
      this.operatorPart('add', this.m.node.operator, this.m.type.node + 10),
      container,
    );

    const sumFlow = this.flowPorts(sumKey, `${path}.plus`);
    this.declarePort(
      sumKey,
      'residual.in',
      `${path}.plus`,
      { kind: 'edge', edge: 'right' },
      'right',
      'in',
      ['residual'],
      'floor',
    );

    let cursor = bottom(sum) + this.m.gaps.flow;
    let previous = sumFlow.in;
    let last: Rect = sum;
    let lastTail = sumFlow.in;

    for (const [index, child] of node.children.entries()) {
      const item = this.placeOperation(child, cursor, `${path}.children[${index}]`, container);
      this.connect(item.head, previous, 'flow');
      previous = item.tail;
      last = item.rect;
      lastTail = item.tail;
      cursor = bottom(item.rect) + this.m.gaps.flow;
    }

    const area = union(sum, last);
    this.add(node.id, node.id, path, 'residual', area, baseNone(), container);
    const groupOut = this.declarePort(
      node.id,
      'flow.out',
      path,
      { kind: 'forward', to: sumFlow.out },
      'none',
      'none',
    );
    const groupIn = this.declarePort(
      node.id,
      'flow.in',
      path,
      { kind: 'forward', to: lastTail },
      'none',
      'none',
    );
    const record: ResidualRecord = {
      id: node.id,
      key: sumKey,
      path,
      sum,
      rect: area,
      tail: groupIn,
      panels: [],
    };
    this.residuals.push(record);

    return {
      id: node.id,
      head: groupOut,
      tail: groupIn,
      rect: area,
      open: record,
    };
  }

  private placeStack(
    stack: Stack,
    top: number,
    path: string,
    container: Rect | undefined,
  ): FlowItem {
    const childrenStart = this.nodes.length;
    const residualsStart = this.residuals.length;
    const children = this.placeList(
      stack.children,
      top + this.m.stack.padTop,
      `${path}.children`,
      container,
    );
    const childrenEnd = this.nodes.length;

    const panelResult = stackPanel(
      stack,
      this.nodes.slice(childrenStart, childrenEnd),
      bottom(children.rect),
      top,
      this.axis,
      this.sides,
      this.m,
    );
    const panel = panelResult.panel;

    this.add(
      stack.id,
      stack.id,
      path,
      'stack',
      panel,
      panelResult.component,
      container,
    );

    for (let index = childrenStart; index < this.nodes.length; index++) {
      this.outside[index] = panel;
    }
    for (const record of this.residuals.slice(residualsStart)) {
      record.panels.push({ rect: panel, ...(record === children.open ? { floor: true } : {}) });
    }

    for (const repeat of repeatPlacements(stack, panel, path, this.m)) {
      this.add(repeat.id, repeat.key, repeat.path, repeat.kind, repeat.area, repeat.component);
    }

    const flowOut = this.declarePort(
      stack.id,
      'flow.out',
      path,
      { kind: 'forward', to: children.head },
      'none',
      'none',
    );
    const flowIn = this.declarePort(
      stack.id,
      'flow.in',
      path,
      { kind: 'forward', to: children.tail },
      'none',
      'none',
    );

    return {
      id: stack.id,
      head: flowOut,
      tail: flowIn,
      rect: panel,
      ...(children.open !== undefined ? { open: children.open } : {}),
    };
  }

  private placeDetails(top: number): void {
    let cursor = top;

    for (const [index, detail] of this.doc.details.entries()) {
      const path = `details[${index}]`;
      const measurement = measureDetailBody(detail.body, this.m);
      const size = detailBodySize(detail.body, measurement, this.m);
      const anchor = this.rectOf(detail.anchor);
      const originTop = this.doc.details.length === 1 && anchor !== undefined
        ? Math.max(cursor, Math.round(centeredOrigin(snappedCenterOf(anchor).y, size.height) - this.m.gaps.note))
        : cursor;
      const origin = rect(
        this.m.canvas.width - this.m.canvas.right - size.width,
        originTop,
        size.width,
        size.height,
      );
      const container: Rect = { ...origin };

      if (detail.body.kind === 'swiglu') {
        this.placeDetailTitle(detail, origin, path);
        this.placeSwiGLU(detail.body, origin, path, container, measurement);
      } else {
        this.placeMoE(detail, detail.body, origin, path, container, measurement);
      }

      this.add(
        detail.id,
        detail.id,
        path,
        'detail',
        origin,
        basePanel({
          fill: detail.tone === 'accent' ? 'none' : 'detail',
          stroke: detail.tone === 'accent' ? 'accent' : 'ink',
          dashed: true,
          dash: detail.tone === 'accent' ? COMPONENT_RULES.detail.dash.accent : COMPONENT_RULES.detail.dash.neutral,
          radius: this.m.panel.radius.detail,
          width: this.m.panel.border,
          intrinsic: { width: origin.width, height: origin.height },
        }),
      );

      const below = this.doc.notes.filter(
        (note) => note.anchor === detail.id && note.position.startsWith('below'),
      );
      const reserved = below.reduce(
        (sum, note) => sum + measureNote(note, this.m).height + this.m.gaps.note,
        0,
      );
      cursor = bottom(origin) + this.m.gaps.detail + reserved;
    }

    for (const detail of this.doc.details) {
      const target = this.rectOf(detail.id);
      const source = this.rectOf(detail.anchor);
      if (target === undefined || source === undefined) continue;
      const above = bottom(target) < source.y;
      const from = this.declarePort(
        detail.anchor,
        above ? 'detail.out.top' : 'detail.out.right',
        this.byKey.get(detail.anchor)?.path ?? detail.anchor,
        { kind: 'edge', edge: above ? 'top' : 'right', ...(above ? { offset: 0 } : {}) },
        above ? 'none' : 'right',
        'out',
        ['detail'],
        'floor',
      );
      const to = this.declarePort(
        detail.id,
        above ? 'detail.in.bottom' : 'detail.in.left',
        this.byKey.get(detail.id)?.path ?? detail.id,
        { kind: 'edge', edge: above ? 'bottom' : 'left', ...(above ? { offset: 50 } : {}) },
        above ? 'none' : 'left',
        'in',
        ['detail'],
        'floor',
        'never',
      );
      this.connect(from, to, 'detail', [], detail.tone === 'accent', false);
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
      this.textPart(detail.title, 'ink', 'start', this.m.type.node + 4, STRONG, height),
    );
  }

  private placeSwiGLU(
    body: SwiGLU,
    origin: Rect,
    path: string,
    container: Rect,
    measurement: BodyMeasurement,
  ): void {
    const { output, activation, input, gate, multiply } = swigluPlacement(
      body,
      origin,
      measurement,
      this.m,
    );

    this.add(body.output.id, body.output.id, `${path}.body.output`, 'operation', output,
      detailBox(body.output.label, 'plain', false, measurement.parts.output, this.m), container);
    this.add(body.activation.id, body.activation.id, `${path}.body.activation`, 'operation',
      activation, detailBox(body.activation.label, 'plain', false, measurement.parts.activation, this.m), container);
    this.add(body.input.id, body.input.id, `${path}.body.input`, 'operation', input,
      detailBox(body.input.label, 'plain', false, measurement.parts.input, this.m), container);
    this.add(body.gate.id, body.gate.id, `${path}.body.gate`, 'operation', gate,
      detailBox(body.gate.label, 'plain', false, measurement.parts.gate, this.m), container);

    this.add(
      body.id,
      `${body.id}#multiply`,
      `${path}.body.multiply`,
      'decoration',
      multiply,
      this.operatorPart('multiply', this.m.node.multiply, this.m.type.node),
      container,
    );

    const outputFlow = this.flowPorts(body.output.id, `${path}.body.output`);
    const activationFlow = this.flowPorts(body.activation.id, `${path}.body.activation`);
    const inputFlow = this.flowPorts(body.input.id, `${path}.body.input`);
    const gateFlow = this.flowPorts(body.gate.id, `${path}.body.gate`);
    const multiplyIn = this.declarePort(
      `${body.id}#multiply`,
      'join.in',
      `${path}.body.multiply`,
      { kind: 'edge', edge: 'right' },
      'right',
      'in',
    );
    const multiplyOut = this.declarePort(
      `${body.id}#multiply`,
      'join.out',
      `${path}.body.multiply`,
      { kind: 'edge', edge: 'left' },
      'left',
      'out',
    );

    this.connect(inputFlow.out, activationFlow.in, 'flow');
    this.connect(activationFlow.out, outputFlow.in, 'flow');
    const join = snappedCenterOf(multiply).y;
    this.connect(
      gateFlow.out,
      multiplyIn,
      'flow',
      [point(axisOf(gate), join)],
      false,
      false,
    );
    const activationJoin = this.declarePort(
      body.activation.id,
      'join.in',
      `${path}.body.activation`,
      {
        kind: 'point',
        at: { x: axisOf(activation) - activation.x, y: join - activation.y },
      },
      'none',
      'in',
    );
    this.connect(multiplyOut, activationJoin, 'flow', [], false, false, true);
  }

  private placeMoE(
    detail: Detail,
    body: MoE,
    origin: Rect,
    path: string,
    container: Rect,
    measurement: BodyMeasurement,
  ): void {
    const { sum, shared, routed, router, ellipsis } = moePlacement(
      body,
      origin,
      measurement,
      this.m,
    );

    this.add(body.id, body.id, `${path}.body`, 'decoration', origin, baseNone(), container);
    const sumFlow = this.flowPorts(`${body.id}#sum`, `${path}.body.sum`);
    this.add(
      body.id,
      `${body.id}#sum`,
      `${path}.body.sum`,
      'decoration',
      sum,
      this.operatorPart('add', this.m.node.operator, this.m.type.node + 10),
      container,
    );
    this.add(body.router.id, body.router.id, `${path}.body.router`, 'operation', router,
      detailBox(body.router.label, 'accent', true, measurement.parts.router, this.m), container);
    const routerFlow = this.flowPorts(body.router.id, `${path}.body.router`);

    for (const [key, expert, box] of [
      ['shared', body.shared, shared],
      ['routed', body.routed, routed],
    ] as const) {
      this.add(expert.id, expert.id, `${path}.body.${key}`, 'operation', box,
        detailBox(expert.label, 'muted', true, measurement.parts[key], this.m), container);
      const expertFlow = this.flowPorts(expert.id, `${path}.body.${key}`);
      const badgeMeasurement = measurement.badges[key];
      const badgeText = badgeMeasurement.lines[0] ?? 0;
      const badgeWidth = Math.max(
        Math.round((this.m.node.badgeWidth * this.m.type.badge) / DEFAULT_METRICS.type.badge),
        badgeText + 2,
      );
      const badgeSlot = Math.max(
        badgeWidth,
        badgeText + COMPONENT_RULES.badge.slotPadding,
      );
      this.add(expert.id, `${expert.id}#badge`, `${path}.body.${key}.badge`, 'decoration',
        rect(
          right(box) - badgeSlot,
          bottom(box) - this.m.gaps.badge,
          badgeWidth,
          this.m.node.badgeHeight,
        ),
        baseBadge({
          text: expert.badge,
          tone: key === 'shared' ? 'ink' : 'accent',
          fontSize: this.m.type.badge,
          weight: STRONG,
          measurement: badgeMeasurement,
          radius: this.m.panel.radius.badge,
        }),
        container,
      );
      this.connect(routerFlow.out, expertFlow.in, 'flow');
      this.connect(expertFlow.out, sumFlow.in, 'flow');
    }

    const dots = this.m.node.ellipsis;
    this.add(body.id, `${body.id}#ellipsis`, `${path}.body.ellipsis`, 'decoration',
      ellipsis,
      baseEllipsis(dots.dot, dots.gap),
      container,
    );
    const bodyOutput = this.declarePort(
      body.id,
      'output',
      `${path}.body.output`,
      { kind: 'point', at: { x: axisOf(sum) - origin.x, y: sum.y - 70 - origin.y } },
      'none',
      'in',
    );
    const bodyInput = this.declarePort(
      body.id,
      'input',
      `${path}.body.input`,
      { kind: 'point', at: { x: axisOf(router) - origin.x, y: bottom(router) + 70 - origin.y } },
      'none',
      'out',
    );
    this.connect(sumFlow.out, bodyOutput, 'flow');
    this.connect(bodyInput, routerFlow.in, 'flow');

    if (detail.title !== undefined) {
      const width = Math.min(origin.width - 40, 480);
      const height = this.m.node.detailTitle;
      this.add(detail.id, `${detail.id}#title`, `${path}.title`, 'decoration',
        rect(right(origin) - 20 - width, origin.y + 40, width, height),
        this.textPart(detail.title, 'ink', 'end', this.m.type.node + 4, STRONG, height),
        container,
      );
    }
  }

  private placeNotes(): void {
    const detailIds = new Set(this.doc.details.map((detail) => detail.id as string));
    const detailListRank = (note: Note): number =>
      note.position.startsWith('below') && detailIds.has(note.anchor) ? 0 : 1;
    const order = this.doc.notes
      .map((note, index) => ({ note, index }))
      .sort((a, b) => detailListRank(a.note) - detailListRank(b.note) || a.index - b.index);

    for (const { note, index } of order) {
      const size = measureNote(note, this.m);
      const anchor = this.rectOf(note.anchor);
      if (anchor === undefined) continue;
      const outside = this.outsideOf(note.anchor);
        const want = noteRect(note, size, anchor, outside, this.m);

      const within = (area: Rect): Rect => {
        const limit = this.m.canvas.width - this.m.canvas.right - area.width;
        return rect(
          Math.round(Math.max(this.m.canvas.left, Math.min(area.x, limit))),
          Math.max(0, area.y),
          area.width,
          area.height,
        );
      };

      const placed = avoidNote(
        within(want),
        within,
        note.position.startsWith('above'),
        this.noteRects,
        this.solids,
        this.m,
      );
      this.add(
        note.id,
        note.id,
        `notes[${index}]`,
        'note',
        placed,
        baseNote({
          ...(size.runs !== undefined ? { runs: size.runs } : {}),
          bullets: size.bullets,
          fontSize: this.m.type.note,
          weight: STRONG,
          lineHeight: this.m.type.line,
          measurement: size.measurement,
        }),
      );
      this.noteLeader(note.anchor, note.id, anchor, placed, note.position);
    }
  }

  /**
   * A detail leader is a straight line into the right band. When a note
   * leader placed afterwards would cross it, the detail takes the first fixed
   * detour that clears every solid and every other route. Routes that declare
   * a sharing exception, such as a residual bypass, do not count as blockers,
   * which matches the crossing check. A detour that cannot clear the rest is
   * not taken, so the crossing stays visible as a diagnostic instead of being
   * hidden behind a worse route.
   */
  private detourDetailLeaders(ports: readonly ResolvedPort[]): void {
    const points = new Map(ports.map((port) => [portKey(port.ref), port.point]));
    const routeOf = (connection: Connection): Point[] => {
      const from = points.get(portKey(connection.from));
      const to = points.get(portKey(connection.to));
      return from === undefined || to === undefined ? [] : [from, ...connection.via, to];
    };
    const solids = this.nodes
      .filter((node) => node.part.paint !== 'none' && node.part.paint !== 'panel')
      .map((node) => node.paintRect ?? node.rect);
    const routes = this.connections.map(routeOf);

    this.connections.forEach((detail, index) => {
      if (detail.kind !== 'detail' || detail.via.length > 0) return;
      const direct = routes[index];
      if (direct === undefined || direct.length !== 2) return;
      const noteIndex = this.connections.findIndex(
        (other, otherIndex) => other.kind === 'note' && routesCross(direct, routes[otherIndex] ?? []),
      );
      if (noteIndex < 0) return;
      const avoid = this.byKey.get(this.connections[noteIndex]?.from.owner ?? '')?.rect;
      const [from, to] = direct;
      if (avoid === undefined || from === undefined || to === undefined) return;
      const others = routes.filter(
        (_, otherIndex) => otherIndex !== index && this.connections[otherIndex]?.shared !== true,
      );
      const via = detailDetours(from, to, avoid, this.m.gaps.note)
        .map((candidate) => candidate.map((stop) => point(stop.x, stop.y)))
        .find((candidate) => routeIsClear([from, ...candidate, to], solids, others));
      if (via !== undefined) this.connections[index] = { ...detail, via };
    });
  }

  private noteLeader(
    anchorKey: string,
    noteKey: string,
    anchor: Rect,
    note: Rect,
    position: Note['position'],
  ): void {
    const noteCx = snappedCenterOf(note).x;
    const noteCy = snappedCenterOf(note).y;
    const anchorCx = snappedCenterOf(anchor).x;
    const anchorCy = snappedCenterOf(anchor).y;
    const clamp = (value: number, low: number, high: number): number =>
      Math.max(low, Math.min(value, high));
    const notePath = this.byKey.get(noteKey)?.path ?? noteKey;
    const anchorPath = this.byKey.get(anchorKey)?.path ?? anchorKey;
    const horizontalAnchorY = clamp(noteCy, anchor.y, bottom(anchor));

    const horizontal =
      position === 'left' ||
      position === 'right' ||
      Math.abs(noteCx - anchorCx) >= Math.abs(noteCy - anchorCy);
    const east = noteCx >= anchorCx;
    const south = noteCy >= anchorCy;
    let sourcePoint = horizontal
      ? {
          x: east ? note.x : right(note),
          y: clamp(horizontalAnchorY, note.y + 8, bottom(note) - 8),
        }
      : {
          x: clamp(anchorCx, note.x + 8, right(note) - 8),
          y: south ? note.y : bottom(note),
        };
    let targetPoint = horizontal
      ? { x: east ? right(anchor) : left(anchor), y: horizontalAnchorY }
      : { x: anchorCx, y: south ? bottom(anchor) : anchor.y };
    let via: readonly Point[] = [];
    if (horizontal) {
      const route = horizontalNoteRoute(note, anchor, east, noteBlockers(this.nodes), this.m.gaps.note);
      sourcePoint = route.source;
      targetPoint = route.target;
      via = route.via;
    } else {
      const route = verticalNoteRoute(note, anchor, south, noteBlockers(this.nodes), this.m.gaps.note);
      sourcePoint = route.source;
      targetPoint = route.target;
      via = route.via;
    }
    const source = this.declarePort(
      noteKey,
      'note.out',
      notePath,
      { kind: 'point', at: { x: sourcePoint.x - note.x, y: sourcePoint.y - note.y } },
      horizontal ? (east ? 'left' : 'right') : (south ? 'up' : 'down'),
      'out',
      ['note'],
    );
    const target = this.declarePort(
      anchorKey,
      `note.${noteKey}.in`,
      anchorPath,
      { kind: 'point', at: { x: targetPoint.x - anchor.x, y: targetPoint.y - anchor.y } },
      horizontal ? (east ? 'right' : 'left') : (south ? 'down' : 'up'),
      'in',
      ['note'],
      'round',
      'never',
    );
    this.connect(source, target, 'note', via, false, false);
  }

  private placeEntrance(main: FlowItem): void {
    const entrance = this.doc.entrance;
    if (entrance === undefined) return;
    const measured = measureRichText(entrance, this.m.type.node + 4, PLAIN, this.m.type.line);
    const width = Math.max(...measured.lines) + 24;
    const area = rect(
      centeredOrigin(this.axis, width),
      bottom(main.rect) + this.m.gaps.entrance,
      width,
      measured.count * this.m.type.line + 4,
    );
    this.add(
      this.doc.id,
      `${this.doc.id}#entrance`,
      'entrance',
      'decoration',
      area,
      this.textPart(entrance, 'ink', 'center', this.m.type.node + 4, PLAIN, this.m.type.line, measured),
    );
    const entranceOut = this.declarePort(
      `${this.doc.id}#entrance`,
      'flow.out',
      'entrance',
      { kind: 'edge', edge: 'top' },
      'up',
      'out',
      ['flow'],
      'floor',
    );
    this.closeResidual(main.open, entranceOut);
    this.connect(entranceOut, main.tail, 'flow');
  }

  private closeResidual(record: ResidualRecord | undefined, next: PortRef): void {
    if (record === undefined) return;
    record.next = next;
  }

  private finishResiduals(): void {
    const resolved = new Map(
      resolvePorts(this.portDeclarations, this.nodes).ports.map((port) => [portKey(port.ref), port]),
    );
    for (const record of this.residuals) {
      const result = residualTap(record, resolved, this.axis, this.m);
      const declaration = result.declaration;
      this.declarePort(
        declaration.ref.owner,
        declaration.ref.name,
        declaration.path,
        declaration.anchor,
        declaration.direction,
        declaration.io,
        declaration.kinds,
      );
      const connection = result.connection;
      this.connect(
        connection.from,
        connection.to,
        connection.kind,
        connection.via,
        false,
        true,
        connection.shared === true,
      );
    }
  }
}

function noteBlockers(nodes: readonly PlacedNode[]): Rect[] {
  return nodes
    .filter((node) => node.part.paint !== 'none' && node.part.paint !== 'panel')
    .map((node) => node.paintRect ?? node.rect);
}

function gapBetween(upper: FlowNode, lower: FlowNode, m: Metrics): number {
  if (upper.kind === 'stack' && upper.repeat !== undefined) return m.gaps.repeat;
  if (upper.kind === 'stack' || lower.kind === 'stack') return m.gaps.panel;
  if (upper.kind === 'residual' || lower.kind === 'residual') return m.gaps.block;
  return m.gaps.flow;
}
