export type {
  BoxTone,
  Detail,
  DetailBody,
  DiagramDoc,
  Diagnostic,
  DiagnosticCode,
  FlowNode,
  Metrics,
  MoE,
  MoEExpert,
  NodeId,
  NonEmpty,
  Note,
  NoteAlign,
  NotePosition,
  Operation,
  OperationRole,
  Palette,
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
  Side,
  Stack,
  StackTier,
  SwiGLU,
  SwiGLUPart,
  TextWeight,
  Wire,
  WireKind,
} from './model.ts';

export { DiagramError, isNodeId } from './model.ts';

export {
  br,
  detail,
  diagram,
  em,
  moe,
  note,
  operation,
  residual,
  stack,
  swiglu,
} from './author.ts';

export type {
  DetailInput,
  DiagramInput,
  MoEExpertInput,
  MoEInput,
  NoteInput,
  OperationInput,
  PaletteInput,
  PartInput,
  ResidualInput,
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
  tokensFromTheme,
} from './theme.ts';
export type { DiagramTheme, DiagramTokens } from './theme.ts';

export { FIGTREE_FALLBACK_ADVANCE, FIGTREE_UNITS_PER_EM, advanceOf, widthOf } from './text-width.ts';
