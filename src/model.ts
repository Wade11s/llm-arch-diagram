export type NonEmpty<T> = readonly [T, ...T[]];

export type NodeId = string & { readonly __brand: 'NodeId' };

const NODE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

/**
 * Verify a branded node id.
 *
 * An id is a non-empty, path-safe token. It may contain letters, digits, dots,
 * underscores, colons, and inner dashes, and must start with a letter or digit.
 */
export function isNodeId(value: unknown): value is NodeId {
  return typeof value === 'string' && NODE_ID_PATTERN.test(value);
}

export type RichRun = string | { readonly em: string } | { readonly br: true };
export type RichText = readonly RichRun[];

/**
 * The semantic role of one main-column box.
 *
 * A role fixes the natural width band, the row height, the fill, and the type
 * size; the author never writes a colour or a pixel size. `router` and `expert`
 * are the named parts a MoE detail draws, so one table covers both scenes.
 */
export type OperationRole =
  | 'io'
  | 'embedding'
  | 'norm'
  | 'attention'
  | 'ffn'
  | 'moe'
  | 'router'
  | 'expert'
  | 'output'
  | 'generic'
  | 'side';

export interface Side {
  readonly id: NodeId;
  readonly label: RichText;
}

export interface Operation {
  readonly kind: 'operation';
  readonly id: NodeId;
  readonly role: OperationRole;
  readonly label: RichText;
  readonly side?: Side;
}

export interface Residual {
  readonly kind: 'residual';
  readonly id: NodeId;
  readonly children: NonEmpty<Operation>;
}

/**
 * A nesting tier. The outer tier is the grey panel; the repeat tier is
 * the document repeat colour, because it is the one panel an author tints.
 */
export type StackTier = 'outer' | 'repeat';

export interface Repeat {
  /** Draw the measured brace at the panel's lower left. */
  readonly brace?: boolean;
  /** Draw this one-line rich text where the count sits. It is not parsed as a number. */
  readonly label?: RichText;
}

export interface Stack {
  readonly kind: 'stack';
  readonly id: NodeId;
  readonly tier: StackTier;
  /** A brace, a label, or both. At least one is required when this field is present. */
  readonly repeat?: Repeat;
  readonly children: NonEmpty<FlowNode>;
}

export type FlowNode = Operation | Residual | Stack;

/** One named node inside a SwiGLU body. */
export interface SwiGLUPart {
  readonly id: NodeId;
  readonly label: RichText;
}

export interface SwiGLU {
  readonly kind: 'swiglu';
  readonly id: NodeId;
  readonly input: SwiGLUPart;
  readonly activation: SwiGLUPart;
  readonly gate: SwiGLUPart;
  readonly output: SwiGLUPart;
}

/** One named expert inside a MoE body. The badge is its routing count. */
export interface MoEExpert {
  readonly id: NodeId;
  readonly label: RichText;
  readonly badge: string;
}

export interface MoE {
  readonly kind: 'moe';
  readonly id: NodeId;
  readonly router: SwiGLUPart;
  readonly shared: MoEExpert;
  readonly routed: MoEExpert;
}

export type DetailBody = SwiGLU | MoE;

export interface Detail {
  readonly kind: 'detail';
  readonly id: NodeId;
  /** A main-column node or any named part inside another detail. */
  readonly anchor: NodeId;
  readonly title?: RichText;
  readonly tone: 'neutral' | 'accent';
  readonly body: DetailBody;
}

/**
 * Where a note sits relative to its anchor. `align` shifts an `above` or
 * `below` note along the anchor edge; `end` right-aligns a list under a panel.
 */
export type NotePosition =
  | 'above-left'
  | 'above'
  | 'above-right'
  | 'left'
  | 'right'
  | 'below-left'
  | 'below'
  | 'below-right';

export type NoteAlign = 'start' | 'center' | 'end';

export interface Note {
  readonly kind: 'note';
  readonly id: NodeId;
  readonly anchor: NodeId;
  readonly position: NotePosition;
  readonly align?: NoteAlign;
  readonly text?: RichText;
  readonly bullets?: NonEmpty<RichText>;
}

/** The three document colours. Everything else comes from the token table. */
export interface Palette {
  readonly title: string;
  readonly accent: string;
  readonly repeat: string;
}

export interface DiagramDoc {
  readonly spec: 'llm-arch-diagram/2';
  readonly id: NodeId;
  readonly title: RichText;
  readonly palette: Palette;
  readonly entrance?: RichText;
  readonly main: NonEmpty<FlowNode>;
  readonly details: readonly Detail[];
  readonly notes: readonly Note[];
}

export interface Diagnostic {
  readonly code: DiagnosticCode;
  readonly path: string;
  readonly message: string;
}

export type DiagnosticCode =
  | 'id.invalid'
  | 'id.duplicate'
  | 'children.empty'
  | 'repeat.invalid'
  | 'rich-text.invalid'
  | 'anchor.unknown'
  | 'anchor.invalid'
  | 'field.missing'
  | 'field.invalid'
  | 'enum.invalid'
  | 'kind.invalid'
  | 'spec.unsupported'
  | 'geometry.invalid'
  | 'port.unknown'
  | 'port.duplicate'
  | 'port.invalid'
  | 'connection.unresolved'
  | 'connection.endpoint'
  | 'connection.direction'
  | 'connection.marker'
  | 'connection.crossing'
  | 'layout.overlap'
  | 'layout.outside-canvas'
  | 'text.overflow'
  | 'text.measurement-stale'
  | 'paint.order'
  | 'runs.layout'
  | 'text.emphasis'
  | 'badge.overlap'
  | 'text.contrast'
  | 'relation.band';

/** A rejected document. The first diagnostic is exposed as { code} and { path}. */
export const DIAGNOSTIC_CODES = [
  'id.invalid',
  'id.duplicate',
  'children.empty',
  'repeat.invalid',
  'rich-text.invalid',
  'anchor.unknown',
  'anchor.invalid',
  'field.missing',
  'field.invalid',
  'enum.invalid',
  'kind.invalid',
  'spec.unsupported',
  'geometry.invalid',
  'port.unknown',
  'port.duplicate',
  'port.invalid',
  'connection.unresolved',
  'connection.endpoint',
  'connection.direction',
  'connection.marker',
  'connection.crossing',
  'layout.overlap',
  'layout.outside-canvas',
  'text.overflow',
  'text.measurement-stale',
  'paint.order',
  'runs.layout',
  'text.emphasis',
  'badge.overlap',
  'text.contrast',
  'relation.band',
] as const satisfies readonly DiagnosticCode[];

export class DiagramError extends Error {
  readonly diagnostics: NonEmpty<Diagnostic>;

  constructor(diagnostics: NonEmpty<Diagnostic>) {
    const [first] = diagnostics;
    super(`${first.code} at ${first.path || '<root>'}: ${first.message}`);
    this.name = 'DiagramError';
    this.diagnostics = diagnostics;
  }

  get code(): DiagnosticCode {
    return this.diagnostics[0].code;
  }

  get path(): string {
    return this.diagnostics[0].path;
  }
}

export function fail(code: DiagnosticCode, path: string, message: string): never {
  throw new DiagramError([{ code, path, message }]);
}

export function joinPath(base: string, key: string): string {
  return base === '' ? key : `${base}.${key}`;
}

export function underPath<T>(path: string, build: () => T): T {
  try {
    return build();
  } catch (error) {
    if (error instanceof DiagramError && path !== '') {
      const [first, ...rest] = error.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        path: prefixPath(path, diagnostic.path),
      }));
      throw new DiagramError([first, ...rest]);
    }
    throw error;
  }
}

function prefixPath(prefix: string, path: string): string {
  if (path === '') return prefix;
  return path.startsWith('[') ? `${prefix}${path}` : `${prefix}.${path}`;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Transform {
  readonly x: number;
  readonly y: number;
}

export interface Rect extends Point {
  readonly width: number;
  readonly height: number;
}

export type PlacedNodeKind =
  | 'operation'
  | 'residual'
  | 'stack'
  | 'detail'
  | 'note'
  | 'decoration';

/** Text weight used by the advance table. */
export type TextWeight = 400 | 700;

export interface MeasuredLine {
  readonly width: number;
  readonly top: number;
  readonly height: number;
  readonly baseline: number;
}

export interface MeasuredText {
  readonly fontSize: number;
  readonly weight: TextWeight;
  readonly lines: readonly number[];
  readonly count: number;
  readonly lineHeight?: number;
  readonly lineBoxes?: readonly MeasuredLine[];
}

export interface MeasuredNote {
  readonly text?: MeasuredText;
  readonly bullets: readonly MeasuredText[];
}

export interface Anchors {
  readonly geometricCenter: Point;
  readonly alignmentCenter: Point;
  readonly paintCenter: Point;
  readonly visualCenter?: Point;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly baseline?: number;
}

/** How a box is filled. The role table, not the author, picks one. */
export type BoxTone = 'plain' | 'muted' | 'dark' | 'accent';

/**
 * What a placed rectangle paints. The layout never names a tag, a class, or a
 * path; the renderer switches on {part} and owns the markup for each variant.
 */
export type PanelDash =
  | { readonly dashed: false; readonly dash?: never }
  | { readonly dashed: true; readonly dash: readonly number[] };

export type PlacedPart =
  | {
      readonly paint: 'box';
      readonly tone: BoxTone;
      readonly align: 'center' | 'start';
      readonly runs: RichText;
      readonly fontSize: number;
      readonly weight: TextWeight;
      /** Line pitch shared by layout, text checks, and rendering. */
      readonly lineHeight: number;
      readonly measurement?: MeasuredText;
      /** Horizontal padding inside the border, shared with the width check. */
      readonly inset: number;
      /** Corner radius, chosen by the role table. */
      readonly radius: number;
    }
  | ({
      readonly paint: 'panel';
      readonly fill: 'outer' | 'repeat' | 'detail' | 'none';
      readonly stroke: 'ink' | 'accent';
      readonly radius: number;
      readonly width: number;
    } & PanelDash)
  | {
      readonly paint: 'note';
      readonly runs?: RichText;
      readonly bullets: readonly RichText[];
      readonly fontSize: number;
      readonly weight: TextWeight;
      readonly lineHeight: number;
      readonly measurement?: MeasuredNote;
    }
  | {
      readonly paint: 'badge';
      readonly text: string;
      readonly tone: 'ink' | 'accent';
      readonly fontSize: number;
      readonly weight: TextWeight;
      readonly measurement?: MeasuredText;
      readonly radius: number;
    }
  | {
      readonly paint: 'operator';
      readonly operator: 'add' | 'multiply';
      readonly fontSize: number;
      readonly weight: TextWeight;
      readonly measurement?: MeasuredText;
      readonly visualCenter?: Point;
      readonly visualOffset?: Point;
    }
  | {
  readonly paint: 'brace';
  /** Filled outline in the brace's own pixel units; its bounding box is the whole unit box. */
  readonly path: string;
  /** Size of the unit box the path is written in. The placed rect is this box scaled. */
  readonly units: { readonly width: number; readonly height: number };
  }
  | { readonly paint: 'ellipsis'; readonly dot: number; readonly gap: number }
  | {
      readonly paint: 'text';
      readonly runs: RichText;
      readonly tone: 'ink' | 'muted' | 'accent' | 'title';
      readonly align: 'start' | 'center' | 'end';
      readonly fontSize: number;
      readonly weight: TextWeight;
      /** Line box in pixels when it differs from the metrics text line. */
      readonly lineHeight?: number;
      readonly measurement?: MeasuredText;
    }
  | { readonly paint: 'none' };

/**
 * One placed rectangle.
 *
 * {key} is unique across the diagram. It is the document id for an authored
 * node and `id#part` for a derived part; document ids cannot contain `#`, so the
 * two never collide. {id} is always the authored node that owns the rectangle,
 * and {path} is the document path used by diagnostics, extended with a part
 * segment such as `.plus` for derived geometry.
 */
export interface PlacedNode {
  readonly key: string;
  readonly id: NodeId;
  readonly path: string;
  readonly kind: PlacedNodeKind;
  readonly rect: Rect;
  readonly intrinsic?: Size;
  readonly localRect?: Rect;
  readonly transform?: Transform;
  readonly paintRect?: Rect;
  readonly anchors?: Anchors;
  readonly part: PlacedPart;
}

/** A connector between two placed keys; {points} is the final polyline. */
export type WireKind = 'flow' | 'residual' | 'side' | 'detail' | 'note';

export type PortName = string & { readonly __brand: 'PortName' };
export type PortDirection = 'up' | 'right' | 'down' | 'left' | 'none';
export type PortIO = 'in' | 'out' | 'both' | 'none';

export interface PortRef {
  readonly owner: string;
  readonly name: PortName;
}

export type PortAnchor =
  | { readonly kind: 'center' }
  | { readonly kind: 'edge'; readonly edge: 'top' | 'right' | 'bottom' | 'left'; readonly offset?: number }
  | { readonly kind: 'point'; readonly at: Point }
  | { readonly kind: 'forward'; readonly to: PortRef };

export interface PortDecl {
  readonly ref: PortRef;
  readonly path: string;
  readonly anchor: PortAnchor;
  readonly precision?: 'floor' | 'round';
  readonly direction: PortDirection;
  readonly io: PortIO;
  readonly kinds: readonly WireKind[];
  readonly marker?: 'never';
}

export interface ResolvedPort extends PortDecl {
  readonly local: Point;
  readonly point: Point;
}

export interface Connection {
  readonly from: PortRef;
  readonly to: PortRef;
  readonly kind: WireKind;
  readonly path: string;
  readonly via: readonly Point[];
  readonly accent?: boolean;
  readonly arrow?: false;
  readonly shared?: boolean;
}

export interface Wire {
  readonly from: string;
  readonly to: string;
  readonly kind: WireKind;
  readonly points: readonly Point[];
  readonly rect?: Rect;
  readonly paintRect?: Rect;
  readonly markerTip?: Point;
  /** Painted in the document accent instead of the ink colour. */
  readonly accent?: boolean;
  /** Set to false for a connector that is a join, not a signal. */
  readonly arrow?: false;
}

export interface PlacedDiagram {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly PlacedNode[];
  readonly wires: readonly Wire[];
  readonly ports?: readonly ResolvedPort[];
  readonly connections?: readonly Connection[];
  readonly diagnostics?: readonly Diagnostic[];
}

export interface ResolvedDiagram extends PlacedDiagram {
  readonly ports: readonly ResolvedPort[];
  readonly connections: readonly Connection[];
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Integer geometry constants. The layout owns the values; this type fixes the
 * table's shape so every consumer reads the same named measures.
 */
export interface Metrics {
  readonly canvas: {
    /** Canonical canvas width. Height follows the content. */
    readonly width: number;
    /** Main-column axis. Titles, the main flow, and the entrance share it. */
    readonly axis: number;
    /** Top of the main content, below the title. */
    readonly top: number;
    readonly left: number;
    readonly right: number;
    readonly bottom: number;
  };
  readonly node: {
    readonly operator: number;
    readonly multiply: number;
    readonly badgeWidth: number;
    readonly badgeHeight: number;
    readonly ellipsis: { readonly dot: number; readonly gap: number };
    readonly attentionLine: number;
    readonly attentionPad: number;
    readonly detailTitle: number;
  };
  readonly gaps: {
    readonly flow: number;
    readonly block: number;
    readonly panel: number;
    readonly repeat: number;
    readonly detail: number;
    readonly note: number;
    readonly side: number;
    readonly badge: number;
    readonly band: number;
    readonly entrance: number;
  };
  readonly stack: {
    readonly insetInner: number;
    readonly insetOuter: number;
    readonly padTop: number;
    readonly padBottom: number;
  };
  readonly panel: {
    readonly border: number;
    readonly radius: {
      readonly outer: number;
      readonly repeat: number;
      readonly detail: number;
      readonly node: number;
      readonly expert: number;
      readonly badge: number;
    };
  };
  readonly lane: {
    readonly residual: number;
  };
  readonly type: {
    readonly title: number;
    readonly titleLine: number;
    readonly node: number;
    readonly note: number;
    readonly bullet: number;
    readonly badge: number;
    readonly count: number;
    readonly small: number;
    readonly line: number;
    readonly strong: TextWeight;
  };
}

export interface RenderedDiagram {
  readonly html: string;
  readonly placed: ResolvedDiagram;
  readonly diagnostics: readonly Diagnostic[];
}
