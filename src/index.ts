/**
 * Public entry for atlas-diagram.
 *
 * Layout, checking, and rendering land in later units; this entry only exports
 * the canonical document, its constructors, and the unknown-JSON parser.
 */

export type {
  Accent,
  Detail,
  DetailBody,
  DiagramDoc,
  Diagnostic,
  DiagnosticCode,
  FlowNode,
  Junction,
  Metrics,
  MoE,
  NodeId,
  NonEmpty,
  Note,
  Operation,
  OperationRole,
  Override,
  PlacedDiagram,
  PlacedNode,
  PlacedNodeKind,
  Point,
  Rect,
  RenderOptions,
  RenderedDiagram,
  Residual,
  RichRun,
  RichText,
  Row,
  Side,
  Stack,
  StackTone,
  SwiGLU,
  Tone,
  Wire,
  WireKind,
} from './model.ts';

export { DiagramError, isNodeId } from './model.ts';

export {
  br,
  detail,
  diagram,
  em,
  junction,
  moe,
  note,
  operation,
  residual,
  row,
  stack,
  swiglu,
} from './author.ts';

export type {
  DetailInput,
  DiagramInput,
  JunctionInput,
  MoEInput,
  NoteInput,
  OperationInput,
  ResidualInput,
  RowInput,
  SideInput,
  StackInput,
  SwiGLUInput,
} from './author.ts';

export { parseDiagram } from './parse.ts';
