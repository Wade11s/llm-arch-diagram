/**
 * Public entry for atlas-diagram.
 *
 * The document, its constructors, the parser, the deterministic layout, the
 * geometry checks, the renderer, and the package theme. Nothing else is public.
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
  PartTone,
  PlacedDiagram,
  PlacedNode,
  PlacedNodeKind,
  PlacedPart,
  Point,
  Rect,
  RenderedDiagram,
  Residual,
  RichRun,
  RichText,
  Row,
  Side,
  Stack,
  StackTone,
  SwiGLU,
  TextWeight,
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

export { DEFAULT_METRICS } from './metrics.ts';

export { layoutDiagram } from './layout.ts';

export { checkDiagram, checkPlaced } from './check.ts';

export { renderDiagram } from './render.ts';
export type { RenderOptions } from './render.ts';

export {
  diagramTheme,
  metricsFromTokens,
  mixWithWhite,
  resolveThemeTokens,
  tokensFromTheme,
} from './theme.ts';
export type { DiagramTheme, DiagramTokens } from './theme.ts';

export { FIGTREE_FALLBACK_ADVANCE, FIGTREE_UNITS_PER_EM, advanceOf, widthOf } from './text-width.ts';
