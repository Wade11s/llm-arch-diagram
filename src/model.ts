/**
 * Canonical document types and placed geometry for atlas-diagram.
 *
 * The document is the single authored value. Layout and rendering derive from
 * it and never mutate it. All ids in this module are branded so an id that has
 * not passed { isNodeId} cannot reach the layout or renderer.
 */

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
  readonly place: 'left' | 'right' | 'footer';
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

export const NOTE_PLACES = ['left', 'right', 'footer'] as const satisfies readonly Note['place'][];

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
  | 'override.unknown'
  | 'override.invalid'
  | 'field.missing'
  | 'field.invalid'
  | 'enum.invalid'
  | 'kind.invalid'
  | 'spec.unsupported';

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

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isOperation(node: FlowNode): node is Operation {
  return node.kind === 'operation';
}

// ---------------------------------------------------------------------------
// Placed geometry
// ---------------------------------------------------------------------------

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

export interface PlacedNode {
  readonly id: NodeId;
  readonly kind: PlacedNodeKind;
  readonly rect: Rect;
}

export type WireKind = 'flow' | 'residual' | 'side' | 'detail' | 'note' | 'brace';

export interface Wire {
  readonly from: NodeId;
  readonly to: NodeId;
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
    readonly width: number;
  };
  readonly columns: {
    readonly main: number;
    readonly detail: number;
    readonly note: number;
    readonly gap: number;
  };
  readonly node: {
    readonly ioHeight: number;
    readonly operationHeight: number;
    readonly junctionSize: number;
    readonly detailHeader: number;
    readonly noteWidth: number;
  };
  readonly gaps: {
    readonly row: number;
    readonly stack: number;
    readonly detail: number;
    readonly note: number;
  };
  readonly panel: {
    readonly paddingX: number;
    readonly paddingY: number;
  };
  readonly lanes: {
    readonly flow: number;
    readonly residual: number;
    readonly side: number;
    readonly detail: number;
    readonly note: number;
  };
}

export interface RenderOptions {
  readonly metrics?: Metrics;
}
export interface RenderedDiagram {
  readonly html: string;
  readonly placed: PlacedDiagram;
  readonly diagnostics: readonly Diagnostic[];
}
