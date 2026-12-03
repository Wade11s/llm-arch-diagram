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

export type OperationRole =
  | 'io'
  | 'embedding'
  | 'norm'
  | 'attention'
  | 'ffn'
  | 'moe'
  | 'router'
  | 'output'
  | 'generic';

export type Tone = 'plain' | 'muted' | 'emphasis';

export interface Side {
  readonly id: NodeId;
  readonly label: RichText;
}

export interface Operation {
  readonly kind: 'operation';
  readonly id: NodeId;
  readonly role: OperationRole;
  readonly label: RichText;
  readonly tone?: Tone;
  readonly side?: Side;
}

export interface Junction {
  readonly kind: 'junction';
  readonly id: NodeId;
  readonly operator: 'add' | 'multiply';
}

export interface Row {
  readonly kind: 'row';
  readonly id: NodeId;
  readonly children: NonEmpty<Operation | Junction>;
}

export interface Residual {
  readonly kind: 'residual';
  readonly id: NodeId;
  readonly children: NonEmpty<Operation>;
}

export type StackTone = 'neutral' | 'contrast' | 'accent';

export interface Stack {
  readonly kind: 'stack';
  readonly id: NodeId;
  readonly tone: StackTone;
  readonly repeat?: { readonly times: number };
  readonly children: NonEmpty<FlowNode>;
}

export type FlowNode = Operation | Junction | Row | Residual | Stack;

export interface SwiGLU {
  readonly kind: 'swiglu';
  readonly input: RichText;
  readonly activation: RichText;
  readonly gate: RichText;
  readonly output: RichText;
}

export interface MoE {
  readonly kind: 'moe';
  readonly router: RichText;
  readonly shared: { readonly label: RichText; readonly badge: string };
  readonly routed: { readonly label: RichText; readonly badge: string };
}

export type DetailBody = Stack | SwiGLU | MoE;

export interface Detail {
  readonly kind: 'detail';
  readonly id: NodeId;
  readonly anchor: NodeId;
  readonly title?: RichText;
  readonly tone: 'neutral' | 'accent';
  readonly body: DetailBody;
}

export interface Note {
  readonly kind: 'note';
  readonly id: NodeId;
  readonly anchor?: NodeId;
  readonly place: 'left' | 'right' | 'detail' | 'footer';
  readonly text?: RichText;
  readonly bullets?: NonEmpty<RichText>;
}

export type Override =
  | { readonly kind: 'nudge'; readonly dx: number; readonly dy: number }
  | { readonly kind: 'size'; readonly width: number; readonly height: number };

export type Accent = 'blue' | 'orange' | 'green' | 'pink' | 'cyan' | 'red' | 'teal';

export const OPERATION_ROLES = [
  'io',
  'embedding',
  'norm',
  'attention',
  'ffn',
  'moe',
  'router',
  'output',
  'generic',
] as const satisfies readonly OperationRole[];

export const OPERATION_TONES = ['plain', 'muted', 'emphasis'] as const satisfies readonly Tone[];

export const STACK_TONES = [
  'neutral',
  'contrast',
  'accent',
] as const satisfies readonly StackTone[];

export const DETAIL_TONES = ['neutral', 'accent'] as const satisfies readonly Detail['tone'][];

export const ACCENTS = [
  'blue',
  'orange',
  'green',
  'pink',
  'cyan',
  'red',
  'teal',
] as const satisfies readonly Accent[];

export const JUNCTION_OPERATORS = ['add', 'multiply'] as const satisfies readonly Junction['operator'][];

export const NOTE_PLACES = ['left', 'right', 'detail', 'footer'] as const satisfies readonly Note['place'][];

export interface DiagramDoc {
  readonly spec: 'atlas-diagram/1';
  readonly id: NodeId;
  readonly title: RichText;
  readonly accent: Accent;
  readonly width?: number;
  readonly entrance?: RichText;
  readonly main: NonEmpty<FlowNode>;
  readonly details: readonly Detail[];
  readonly notes: readonly Note[];
  readonly overrides: Readonly<Record<string, Override>>;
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
  | 'override.unknown'
  | 'override.invalid'
  | 'field.missing'
  | 'field.invalid'
  | 'enum.invalid'
  | 'kind.invalid'
  | 'spec.unsupported'
  | 'layout.overlap'
  | 'layout.outside-canvas'
  | 'text.overflow';

/** A rejected document. The first diagnostic is exposed as { code} and { path}. */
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

/** Reject the current authoring step with one stable diagnostic. */
export function fail(code: DiagnosticCode, path: string, message: string): never {
  throw new DiagramError([{ code, path, message }]);
}

/** Join a document path with one object key. */
export function joinPath(base: string, key: string): string {
  return base === '' ? key : `${base}.${key}`;
}

/**
 * Run a nested authoring step and prefix its diagnostic paths with {path}.
 * Constructors use it so a nested body keeps its own path segment.
 */
export function at<T>(path: string, build: () => T): T {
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

export function isOperation(node: FlowNode): node is Operation {
  return node.kind === 'operation';
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect extends Point {
  readonly width: number;
  readonly height: number;
}

export type PlacedNodeKind =
  | 'operation'
  | 'junction'
  | 'row'
  | 'residual'
  | 'stack'
  | 'detail'
  | 'note'
  | 'decoration';

/** Text weight used by the advance table. */
export type TextWeight = 400 | 700;

export type PartTone = 'plain' | 'muted' | 'emphasis';

/**
 * What a placed rectangle paints. The layout never names a tag, a class, or a
 * path; the renderer switches on {paint} and owns the markup for each variant.
 */
export type PlacedPart =
  | {
      readonly paint: 'box';
      readonly tone: PartTone;
      readonly align: 'center' | 'start';
      readonly runs: RichText;
      readonly fontSize: number;
      readonly weight: TextWeight;
    }
  | {
      readonly paint: 'panel';
      readonly tone: 'neutral' | 'contrast' | 'accent';
      readonly dashed: boolean;
    }
  | {
      readonly paint: 'note';
      readonly runs?: RichText;
      readonly bullets: readonly RichText[];
      readonly fontSize: number;
      readonly weight: TextWeight;
    }
  | {
      readonly paint: 'badge';
      readonly text: string;
      readonly emphasis: boolean;
      readonly fontSize: number;
      readonly weight: TextWeight;
    }
  | { readonly paint: 'operator'; readonly operator: 'add' | 'multiply' }
  | { readonly paint: 'brace' }
  | { readonly paint: 'ellipsis' }
  | {
      readonly paint: 'text';
      readonly runs: RichText;
      readonly tone: 'ink' | 'muted' | 'accent';
      readonly align: 'start' | 'center' | 'end';
      readonly fontSize: number;
      readonly weight: TextWeight;
      /** Line box in pixels when it differs from the metrics text line. */
      readonly lineHeight?: number;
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
  readonly part: PlacedPart;
}

export type WireKind = 'flow' | 'residual' | 'side' | 'detail' | 'note' | 'bus';

/** A connector between two placed keys; {points} is the final polyline. */
export interface Wire {
  readonly from: string;
  readonly to: string;
  readonly kind: WireKind;
  readonly points: readonly Point[];
}

export interface PlacedDiagram {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly PlacedNode[];
  readonly wires: readonly Wire[];
}

/**
 * Integer geometry constants. The layout owns the values; this type fixes the
 * table's shape so every consumer reads the same named measures.
 */
export interface Metrics {
  readonly canvas: {
    readonly marginX: number;
    readonly marginY: number;
    /** Smallest canvas the auto-sizing layout produces. */
    readonly width: number;
    readonly minHeight: number;
  };
  readonly columns: {
    readonly main: number;
    readonly detail: number;
    readonly note: number;
    readonly side: number;
  };
  readonly node: {
    readonly operationHeight: number;
    readonly ioHeight: number;
    readonly junctionSize: number;
    readonly detailHeader: number;
    readonly noteMinHeight: number;
    readonly badge: number;
    readonly badgePadding: number;
    readonly brace: number;
    readonly repeat: number;
    readonly ellipsis: number;
  };
  readonly gaps: {
    readonly row: number;
    readonly stack: number;
    readonly detail: number;
    readonly note: number;
    readonly section: number;
    readonly badge: number;
  };
  readonly panel: {
    readonly paddingX: number;
    readonly paddingY: number;
    readonly border: number;
  };
  readonly lanes: {
    readonly residual: number;
    readonly detail: number;
    readonly note: number;
  };
  readonly type: {
    readonly title: number;
    readonly titleLine: number;
    readonly node: number;
    readonly badge: number;
    readonly note: number;
    readonly small: number;
    readonly line: number;
    readonly strong: TextWeight;
  };
}

export interface RenderedDiagram {
  readonly html: string;
  readonly placed: PlacedDiagram;
  readonly diagnostics: readonly Diagnostic[];
}
