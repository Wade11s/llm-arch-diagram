import type {
  Detail,
  DetailBody,
  DiagramDoc,
  FlowNode,
  MoE,
  MoEExpert,
  NodeId,
  NonEmpty,
  Note,
  NoteAlign,
  Operation,
  OperationRole,
  Palette,
  Repeat,
  Residual,
  RichRun,
  RichText,
  Side,
  Stack,
  StackTier,
  SwiGLU,
  SwiGLUPart,
} from './model.ts';
import {
  underPath,
  fail,
  isNodeId,
  isRecord,
} from './model.ts';

const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;

function requireRecord(value: unknown, path = ''): void {
  if (!isRecord(value)) {
    fail('field.invalid', path, 'expected an object');
  }
}

export const OPERATION_ROLES = [
  'io',
  'embedding',
  'norm',
  'attention',
  'ffn',
  'moe',
  'router',
  'expert',
  'output',
  'generic',
  'side',
] as const satisfies readonly OperationRole[];

export const STACK_TIERS = ['outer', 'repeat'] as const satisfies readonly StackTier[];

export const DETAIL_TONES = ['neutral', 'accent'] as const satisfies readonly Detail['tone'][];

export const NOTE_POSITIONS = [
  'above-left',
  'above',
  'above-right',
  'left',
  'right',
  'below-left',
  'below',
  'below-right',
] as const satisfies readonly Note['position'][];

export const NOTE_ALIGNS = ['start', 'center', 'end'] as const satisfies readonly NoteAlign[];

/**
 * The visual language of the reference diagrams, in reading order.
 *
 * Each entry becomes one section of `references/style.md`. Every number is a
 * placeholder: `{{html.<metric>.<stat>}}` reads `scripts/style-measurements.json`,
 * `{{image.<metric>.<stat>}}` reads its image half, and `{{package.<path>}}`
 * reads the exported default tables. `bun run skill:build` fills them and
 * `bun run style:check` fails on a number that is not in one of those sources,
 * so the reference cannot drift from what the package draws.
 */
export const STYLE_GUIDANCE = {
  /**
   * One line at the top of the canvas, in the accent colour and never in ink. Add a second line only when the model name and its size need different lines. The most common page sets the title at {{html.titleFontSize.mode}}px [measured html] on a {{html.canvasWidth.mode}}px [measured html] canvas; the package title is {{package.metrics.type.title}}px [package] at weight {{package.metrics.type.strong}} [package]. The caption under the column is the entrance, not a second title.
   */
  title: 'Title',
  /**
   * `em()` marks the payload of an annotation: the parameter count, the context length, the number of heads. It is the only inline emphasis the reference uses. Three pages in four carry at most {{html.accentEmphasis.p75}} accent runs [measured html] and the busiest carries {{html.accentEmphasis.max}} [measured html]; inside the main column three pages in four carry at most {{html.accentLabel.p75}} [measured html]. Emphasise the number or the term, never a whole sentence, and never a node label that is already the only text in its box.
   */
  emphasis: 'Emphasis',
  /**
   * The most common node label size is {{html.nodeFontSize.mode}}px [measured html] against {{package.metrics.type.node}}px [package]. The most common box height is {{html.boxHeight.mode}}px [measured html] against {{package.metrics.node.operator}}px for an operator row [package], with a most common {{html.boxBorder.mode}}px border [measured html] and a most common {{html.boxRadius.mode}}px radius [measured html] against {{package.metrics.panel.radius.node}}px [package]. The images measure the same box height, {{image.boxHeight.mode}}px [measured image], so the two sources agree. Keep a label on one line, and break with `br()` only at a phrase boundary.
   */
  nodes: 'Nodes',
  /**
   * The most common note size is {{html.noteFontSize.mode}}px [measured html] against {{package.metrics.type.note}}px [package], at the most common weight {{html.noteWeight.mode}} [measured html]. They sit outside every panel: in the lane beside the column for long text, against the anchor box for a short number. Half the pages carry between {{html.calloutCount.p25}} [measured html] and {{html.calloutCount.p75}} [measured html] annotations. Write one clause and one number. Choose the position from the `note` enum and let the layout place it.
   */
  notes: 'Notes',
  /**
   * Panels nest {{html.panelDepth.mode}} deep and no deeper [measured html]: an outer plain panel, a tinted repeat panel inside it, and detail panels beside the column, never inside one another. The most common panel border is {{html.panelBorder.mode}}px [measured html] against {{package.metrics.panel.border}}px [package]. The middle half of panel radii sits between {{html.panelRadius.p25}}px [measured html] and {{html.panelRadius.p75}}px [measured html]; the package uses {{package.metrics.panel.radius.outer}}px [package] for the outer panel, {{package.metrics.panel.radius.repeat}}px [package] for the repeat panel, and {{package.metrics.panel.radius.detail}}px [package] for a detail panel.
   */
  panels: 'Panels',
  /**
   * A badge is a small chip at the lower edge of the box it counts. The most common badge is an {{html.badgeRadius.mode}}px radius [measured html] and a {{html.badgeHeight.mode}}px height [measured html], sitting {{html.badgeDy.mode}}px below the owner's top edge [measured html]. The package sizes a badge {{package.metrics.node.badgeWidth}} [package] by {{package.metrics.node.badgeHeight}} [package] at radius {{package.tokens.radius.badge}} [package], {{package.metrics.gaps.badge}}px from its box [package]. A badge carries the routed or shared count, not a second label.
   */
  badges: 'Badges',
  /**
   * A note joins its anchor with a dashed, arrowless leader. The most common leader dashes {{html.leaderDash.mode}}px [measured html] on a {{html.leaderGap.mode}}px gap [measured html], and the longest dashes reach {{html.leaderDash.max}}px [measured html]. A solid line means flow, a dashed one means explanation, and a detail panel uses the same language: a dashed border and a dashed connector to the node it explains.
   */
  leaders: 'Leaders',
  /**
   * Accent says what to carry away, and it is scarce. It marks the title, the emphasis run inside a note, the border of an accented detail panel, and one attention label in the column. Three pages in four keep at most {{html.accentEmphasis.p75}} emphasis runs [measured html], {{html.accentBorder.p75}} accent borders [measured html], and {{html.accentLabel.p75}} accent label inside the column [measured html]. Every page carries the accent in the title, {{html.accentTitle.mode}} [measured html]. Every other role stays ink, panel grey, or the repeat fill.
   */
  accent: 'Accent',
  /**
   * Vertical rhythm: the most common gap between the bottom of a main-column box and the top of the next is {{html.mainGap.mode}}px [measured html], against {{package.metrics.gaps.flow}}px in the package [package]. The images measure a top-to-top pitch of {{image.boxPitch.mode}}px [measured image] for boxes {{image.boxHeight.mode}}px tall [measured image]. Larger gaps separate blocks from the operations inside them. The right band starts {{html.bandGap.mode}}px right of the main panel [measured html], against {{package.metrics.gaps.band}}px [package].
   */
  rhythm: 'Rhythm',
} as const;

export function readNodeId(value: unknown, path: string): NodeId {
  if (!isNodeId(value)) {
    fail(
      'id.invalid',
      path,
      'id must start with a letter or digit and contain only letters, digits, ".", "_", ":", or "-"',
    );
  }
  return value;
}

export function readEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  path: string,
): T {
  if (typeof value !== 'string') {
    fail('enum.invalid', path, `expected one of: ${allowed.join(', ')}`);
  }
  const match = allowed.find((candidate) => candidate === value);
  if (match === undefined) {
    fail('enum.invalid', path, `expected one of: ${allowed.join(', ')}`);
  }
  return match;
}

export function readFiniteNumber(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail('field.invalid', path, 'expected a finite number');
  }
  return value;
}

export function readText(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail('field.invalid', path, 'expected a non-empty string');
  }
  return value;
}

/** A palette colour. Only a concrete six-digit hex is a colour here. */
export function readColour(value: unknown, path: string): string {
  if (typeof value !== 'string' || !HEX_COLOUR.test(value)) {
    fail('field.invalid', path, 'expected a #rrggbb colour');
  }
  return value;
}

export function readRichText(value: unknown, path: string): RichText {
  if (!Array.isArray(value) || value.length === 0) {
    fail('rich-text.invalid', path, 'rich text must be a non-empty array of runs');
  }

  const runs: RichRun[] = [];
  value.forEach((run: unknown, index) => {
    const runPath = `${path}[${index}]`;

    if (typeof run === 'string') {
      if (run.length === 0) {
        fail('rich-text.invalid', runPath, 'text runs must not be empty');
      }
      runs.push(run);
      return;
    }

    if (!isRecord(run)) {
      fail('rich-text.invalid', runPath, 'a run must be a string, {em}, or {br}');
    }

    const hasEm = 'em' in run;
    const hasBr = 'br' in run;

    if (hasEm === hasBr) {
      fail('rich-text.invalid', runPath, 'a run must have exactly one of "em" or "br"');
    }

    if (hasBr) {
      if (run.br !== true) {
        fail('rich-text.invalid', runPath, 'a break run must be {br: true}');
      }
      runs.push({ br: true });
      return;
    }

    if (typeof run.em !== 'string' || run.em.length === 0) {
      fail('rich-text.invalid', runPath, 'an emphasis run must have a non-empty "em" string');
    }
    runs.push({ em: run.em });
  });

  return runs;
}

function requireNonEmpty<T>(value: readonly T[], path: string): NonEmpty<T> {
  if (!Array.isArray(value)) {
    fail('field.invalid', path, 'expected an array');
  }
  if (value.length === 0) {
    fail('children.empty', path, 'expected at least one item');
  }
  return [value[0], ...value.slice(1)];
}

function readRichTextList(value: NonEmpty<RichText>, path: string): NonEmpty<RichText> {
  const items = value.map((text, index) => readRichText(text, `${path}[${index}]`));
  return requireNonEmpty(items, path);
}

export interface SideInput {
  /** Stable id for the attached box. It joins the document namespace and can be anchored. */
  readonly id: string;
  /** The box label. */
  readonly label: RichText;
}

function readSide(input: SideInput, path: string): Side {
  if (!isRecord(input)) {
    fail('field.invalid', path, 'expected an object with an id and a label');
  }
  return {
    id: readNodeId(input.id, `${path}.id`),
    label: readRichText(input.label, `${path}.label`),
  };
}

export interface OperationInput {
  /** Stable node id. */
  readonly id: string;
  /** What the operation does, where `router` and `expert` style the named parts of a MoE detail and `side` styles the box attached by `side`. */
  readonly role: OperationRole;
  /** The visible label. */
  readonly label: RichText;
  /** A small box attached beside the operation, such as RoPE. Its id joins the document and can be anchored. */
  readonly side?: SideInput;
}

/**
 * One operation box in the model column.
 *
 * The role picks the natural width band, row height, fill, and type size from
 * the role table. Detail bodies use the part inputs of `swiglu` and `moe`
 * instead of accepting operation nodes.
 */
export function operation(input: OperationInput): Operation {
  requireRecord(input);
  const id = readNodeId(input.id, 'id');
  const role = readEnum(input.role, OPERATION_ROLES, 'role');
  const label = readRichText(input.label, 'label');
  const attached = input.side === undefined ? undefined : readSide(input.side, 'side');

  return {
    kind: 'operation',
    id,
    role,
    label,
    ...(attached !== undefined ? { side: attached } : {}),
  };
}

export interface ResidualInput {
  /** Stable node id. */
  readonly id: string;
  /** The operations inside the branch, in visual order. */
  readonly children: NonEmpty<Operation>;
}

/**
 * A residual branch.
 *
 * The layout derives the add and the bypass from the adjacent structure, so
 * the author writes only the operations inside the branch.
 */
export function residual(input: ResidualInput): Residual {
  requireRecord(input);
  return {
    kind: 'residual',
    id: readNodeId(input.id, 'id'),
    children: requireNonEmpty(
      input.children.map((child, index) => underPath(`children[${index}]`, () => operation(child))),
      'children',
    ),
  };
}

export interface StackInput {
  /** Stable node id. */
  readonly id: string;
  /** The panel tier, `outer` for the grey panel and `repeat` for the document repeat colour. */
  readonly tier: StackTier;
  /**
   * Draw the shared repeat decoration. `brace` draws the measured brace and
   * `label` draws rich text at the count position. At least one is required.
   * The label is one line. It is not parsed, so a count of 1 or a prefix such
   * as `×2` is legal.
   */
  readonly repeat?: Repeat;
  /** The nodes inside the panel. */
  readonly children: NonEmpty<FlowNode>;
}

/**
 * A panel around a group of flow nodes.
 *
 * A repeated stack draws a brace, a count label, or both at its lower left.
 */
export function stack(input: StackInput): Stack {
  requireRecord(input);
  const id = readNodeId(input.id, 'id');
  const tier = readEnum(input.tier, STACK_TIERS, 'tier');
  const children = requireNonEmpty(
    input.children.map((child, index) => readFlowNode(child, `children[${index}]`)),
    'children',
  );

  let repeat: Repeat | undefined;
  if (input.repeat !== undefined) {
    if (!isRecord(input.repeat)) {
      fail('repeat.invalid', 'repeat', 'repeat must be an object with a "brace" flag and/or a "label"');
    }
    const brace = input.repeat.brace;
    if (brace !== undefined && typeof brace !== 'boolean') {
      fail('field.invalid', 'repeat.brace', 'brace must be a boolean');
    }
    const label = input.repeat.label === undefined
      ? undefined
      : readRepeatLabel(input.repeat.label, 'repeat.label');
    if (brace !== true && label === undefined) {
      fail('repeat.invalid', 'repeat', 'repeat needs a brace, a label, or both');
    }
    repeat = {
      ...(brace === undefined ? {} : { brace }),
      ...(label === undefined ? {} : { label }),
    };
  }

  return {
    kind: 'stack',
    id,
    tier,
    ...(repeat !== undefined ? { repeat } : {}),
    children,
  };
}

function readRepeatLabel(value: unknown, path: string): RichText {
  const label = readRichText(value, path);
  if (label.some((run) => typeof run === 'object' && 'br' in run)) {
    fail('field.invalid', path, 'a repeat label is one line; remove br()');
  }
  return label;
}

function readFlowNode(value: unknown, path: string): FlowNode {
  if (!isRecord(value)) {
    fail('field.invalid', path, 'expected a flow node object');
  }
  return underPath(path, () => {
    switch (value.kind) {
      case 'operation':
        return operation(value as unknown as OperationInput);
      case 'residual':
        return residual(value as unknown as ResidualInput);
      case 'stack':
        return stack(value as unknown as StackInput);
      default:
        return fail('kind.invalid', 'kind', 'expected "operation", "residual", or "stack"');
    }
  });
}

export interface PartInput {
  /** Stable part id. It joins the document namespace and becomes an anchor target. */
  readonly id: string;
  /** The part label. */
  readonly label: RichText;
}

function readPart(input: PartInput, path: string): SwiGLUPart {
  if (!isRecord(input)) {
    fail('field.invalid', path, 'expected an object with an id and a label');
  }
  return {
    id: readNodeId(input.id, `${path}.id`),
    label: readRichText(input.label, `${path}.label`),
  };
}

export interface SwiGLUInput {
  /** Stable body id. It is declared, but it is not an anchor. */
  readonly id: string;
  /** The input box at the bottom of the left column. */
  readonly input: PartInput;
  /** The activation box above the input. */
  readonly activation: PartInput;
  /** The gate box on the right, which feeds the multiply. */
  readonly gate: PartInput;
  /** The output box at the top of the left column. */
  readonly output: PartInput;
}

/**
 * A SwiGLU detail body.
 *
 * Input enters from the bottom, the activation and gate branches meet at a
 * multiply, and the output leaves at the top.
 */
export function swiglu(input: SwiGLUInput): SwiGLU {
  requireRecord(input);
  const id = readNodeId(input.id, 'id');
  return {
    kind: 'swiglu',
    id,
    input: readPart(input.input, 'input'),
    activation: readPart(input.activation, 'activation'),
    gate: readPart(input.gate, 'gate'),
    output: readPart(input.output, 'output'),
  };
}

export interface MoEExpertInput {
  /** Stable expert id. It joins the document namespace and becomes an anchor target. */
  readonly id: string;
  /** The expert label. */
  readonly label: RichText;
  /** The routing count painted at the expert's lower right. */
  readonly badge: string;
}

function readExpert(input: MoEExpertInput, path: string): MoEExpert {
  if (!isRecord(input)) {
    fail('field.invalid', path, 'expected an object with an id, a label, and a badge');
  }
  return {
    id: readNodeId(input.id, `${path}.id`),
    label: readRichText(input.label, `${path}.label`),
    badge: readText(input.badge, `${path}.badge`),
  };
}

export interface MoEInput {
  /** Stable body id. It is declared, but it is not an anchor. */
  readonly id: string;
  /** The router box below the experts. */
  readonly router: PartInput;
  /** The shared expert and its badge. */
  readonly shared: MoEExpertInput;
  /** The routed expert and its badge. */
  readonly routed: MoEExpertInput;
}

/**
 * A Mixture-of-Experts detail body.
 *
 * The router at the bottom fans up into a shared expert and a routed expert,
 * both feed an add above, and badges show the routing counts.
 */
export function moe(input: MoEInput): MoE {
  requireRecord(input);
  const id = readNodeId(input.id, 'id');
  return {
    kind: 'moe',
    id,
    router: readPart(input.router, 'router'),
    shared: readExpert(input.shared, 'shared'),
    routed: readExpert(input.routed, 'routed'),
  };
}

export interface DetailInput {
  /** Stable node id. */
  readonly id: string;
  /** Id of the most specific node the detail explains. Use a main operation, stack, side box, another detail panel, or a named part inside a detail. Do not use its own id, a note id, or a detail body id. */
  readonly anchor: string;
  /** Optional panel title. */
  readonly title?: RichText;
  /** `neutral` draws the dotted detail fill and `accent` draws the accent border. */
  readonly tone: Detail['tone'];
  /** What the panel draws, built with `swiglu` or `moe`. */
  readonly body: DetailBody;
}

/**
 * A right-band panel anchored to a placed node, with a SwiGLU or MoE body.
 *
 * Panels fill the band in declaration order, not in anchor order.
 */
export function detail(input: DetailInput): Detail {
  requireRecord(input);
  const id = readNodeId(input.id, 'id');
  const anchor = readNodeId(input.anchor, 'anchor');
  const tone = readEnum(input.tone, DETAIL_TONES, 'tone');
  const title = input.title === undefined ? undefined : readRichText(input.title, 'title');
  const body = readDetailBody(input.body, 'body');

  return {
    kind: 'detail',
    id,
    anchor,
    ...(title !== undefined ? { title } : {}),
    tone,
    body,
  };
}

export function readDetailBody(value: DetailBody, path: string): DetailBody {
  if (!isRecord(value)) {
    fail('field.invalid', path, 'expected a detail body object');
  }

  return underPath(path, () => {
    switch (value.kind) {
      case 'swiglu':
        return swiglu(value);
      case 'moe':
        return moe(value);
      default: {
        const _exhaustive: never = value;
        return fail(
          'kind.invalid',
          'kind',
          `unknown detail body kind: ${String(_exhaustive)}`,
        );
      }
    }
  });
}

export interface NoteInput {
  /** Stable node id. */
  readonly id: string;
  /** Id of the placed node the note points at. */
  readonly anchor: string;
  /** Where the note sits, either in the lane outside the panel that holds the anchor (`left` and `right`) or against the anchor box (the six `above` and `below` positions). */
  readonly position: Note['position'];
  /** Shifts an above or below note along the anchor edge, and right-aligns an `above-right` or `below-right` note when set to `end`. Ignored by left, right, above-left, and below-left. */
  readonly align?: NoteAlign;
  /** Note text with optional br() line breaks, used with or without bullets. */
  readonly text?: RichText;
  /** Short lines under the text, each measured and drawn on its own line. */
  readonly bullets?: NonEmpty<RichText>;
}

/**
 * A short annotation placed around its anchor.
 *
 * The note measures its own text, avoids earlier notes and painted boxes, and
 * joins the anchor with a leader that has no arrow.
 */
export function note(input: NoteInput): Note {
  requireRecord(input);
  const id = readNodeId(input.id, 'id');
  const anchor = readNodeId(input.anchor, 'anchor');
  const position = readEnum(input.position, NOTE_POSITIONS, 'position');
  const align = input.align === undefined ? undefined : readEnum(input.align, NOTE_ALIGNS, 'align');
  const text = input.text === undefined ? undefined : readRichText(input.text, 'text');
  const bullets =
    input.bullets === undefined ? undefined : readRichTextList(input.bullets, 'bullets');

  if (text === undefined && bullets === undefined) {
    fail('field.missing', 'text', 'a note needs text, bullets, or both');
  }

  return {
    kind: 'note',
    id,
    anchor,
    position,
    ...(align !== undefined ? { align } : {}),
    ...(text !== undefined ? { text } : {}),
    ...(bullets !== undefined ? { bullets } : {}),
  };
}

export interface PaletteInput {
  /** Paints the title. */
  readonly title: string;
  /** Paints emphasis runs and accent details. */
  readonly accent: string;
  /** Fills the repeat tier panel. */
  readonly repeat: string;
}

export function readPalette(input: PaletteInput, path: string): Palette {
  if (!isRecord(input)) {
    fail('field.invalid', path, 'expected an object with title, accent, and repeat colours');
  }
  return {
    title: readColour(input.title, `${path}.title`),
    accent: readColour(input.accent, `${path}.accent`),
    repeat: readColour(input.repeat, `${path}.repeat`),
  };
}

export interface DiagramInput {
  /** Stable document id. */
  readonly id: string;
  /** Document title, mixed from text with em() and br(). */
  readonly title: RichText;
  /** The three document colours, where `title` paints the title, `accent` paints emphasis runs and accent details, and `repeat` fills the repeat tier panel. Ink, the outer grey, and white come from the package token table. */
  readonly palette: PaletteInput;
  /** Caption under the main column, such as the input prompt label. */
  readonly entrance?: RichText;
  /** The model column, in visual order from top to bottom. */
  readonly main: NonEmpty<FlowNode>;
  /** Right-band detail panels, in visual order from top to bottom. */
  readonly details?: readonly Detail[];
  /** Notes placed around the node each one anchors. */
  readonly notes?: readonly Note[];
}

/**
 * Builds the DiagramDoc every other constructor feeds.
 *
 * It owns the title, palette, main column, details, notes, and optional
 * entrance caption.
 */
export function diagram(input: DiagramInput): DiagramDoc {
  requireRecord(input);
  const id = readNodeId(input.id, 'id');
  const title = readRichText(input.title, 'title');
  const palette = readPalette(input.palette, 'palette');
  const entrance = input.entrance === undefined ? undefined : readRichText(input.entrance, 'entrance');
  const main = requireNonEmpty(
    input.main.map((node, index) => readFlowNode(node, `main[${index}]`)),
    'main',
  );
  const details = readList(input.details, 'details').map((entry, index) =>
    underPath(`details[${index}]`, () => {
      requireRecord(entry);
      if (entry.kind !== 'detail') {
        fail('kind.invalid', 'kind', 'expected "detail"');
      }
      return detail(entry as DetailInput);
    }),
  );
  const notes = readList(input.notes, 'notes').map((entry, index) =>
    underPath(`notes[${index}]`, () => {
      requireRecord(entry);
      if (entry.kind !== 'note') {
        fail('kind.invalid', 'kind', 'expected "note"');
      }
      return note(entry as NoteInput);
    }),
  );

  const declared = new Map<string, string>();
  const anchors = new Map<string, string>();
  claimId(declared, id, 'id');
  main.forEach((node, index) => collectFlowIds(node, `main[${index}]`, declared, anchors));
  details.forEach((entry, index) => collectDetailIds(entry, `details[${index}]`, declared, anchors));
  notes.forEach((entry, index) => {
    claimId(declared, entry.id, `notes[${index}].id`);
  });

  details.forEach((entry, index) => {
    const path = `details[${index}].anchor`;
    if (entry.anchor === entry.id) {
      fail('anchor.invalid', path, 'a detail cannot anchor itself');
    }
    requireAnchor(anchors, entry.anchor, path);
  });
  notes.forEach((entry, index) => {
    requireAnchor(anchors, entry.anchor, `notes[${index}].anchor`);
  });

  return {
    spec: 'llm-arch-diagram/2',
    id,
    title,
    palette,
    ...(entrance !== undefined ? { entrance } : {}),
    main,
    details,
    notes,
  };
}

function readList<T>(value: readonly T[] | undefined, path: string): readonly T[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    fail('field.invalid', path, 'expected an array');
  }
  return value;
}

function claimId(declared: Map<string, string>, id: NodeId, path: string): void {
  const previous = declared.get(id);
  if (previous !== undefined) {
    fail('id.duplicate', path, `id "${id}" is already declared at ${previous}`);
  }
  declared.set(id, path);
}

function requireAnchor(
  anchors: ReadonlyMap<string, string>,
  anchor: NodeId,
  path: string,
): void {
  if (anchors.has(anchor)) return;
  fail('anchor.unknown', path, `anchor "${anchor}" is not a placed node, detail, or detail part`);
}

function collectFlowIds(
  node: FlowNode,
  path: string,
  declared: Map<string, string>,
  anchors: Map<string, string>,
): void {
  claimId(declared, node.id, `${path}.id`);
  anchors.set(node.id, `${path}.id`);

  switch (node.kind) {
    case 'operation':
      if (node.side !== undefined) {
        claimId(declared, node.side.id, `${path}.side.id`);
        anchors.set(node.side.id, `${path}.side.id`);
      }
      return;
    case 'residual':
    case 'stack':
      node.children.forEach((child, index) => {
        collectFlowIds(child, `${path}.children[${index}]`, declared, anchors);
      });
      return;
    default: {
      const _exhaustive: never = node;
      return _exhaustive;
    }
  }
}

function collectDetailIds(
  entry: Detail,
  path: string,
  declared: Map<string, string>,
  anchors: Map<string, string>,
): void {
  claimId(declared, entry.id, `${path}.id`);
  anchors.set(entry.id, `${path}.id`);

  const body = entry.body;
  claimId(declared, body.id, `${path}.body.id`);

  switch (body.kind) {
    case 'swiglu': {
      const parts = [
        ['input', body.input],
        ['activation', body.activation],
        ['gate', body.gate],
        ['output', body.output],
      ] as const;
      for (const [key, part] of parts) {
        claimId(declared, part.id, `${path}.body.${key}.id`);
        anchors.set(part.id, `${path}.body.${key}.id`);
      }
      return;
    }
    case 'moe': {
      claimId(declared, body.router.id, `${path}.body.router.id`);
      anchors.set(body.router.id, `${path}.body.router.id`);
      const experts = [
        ['shared', body.shared],
        ['routed', body.routed],
      ] as const;
      for (const [key, expert] of experts) {
        claimId(declared, expert.id, `${path}.body.${key}.id`);
        anchors.set(expert.id, `${path}.body.${key}.id`);
      }
      return;
    }
    default: {
      const _exhaustive: never = body;
      return _exhaustive;
    }
  }
}

/**
 * Builds one accent emphasis run for a RichText array.
 *
 * @param text The text to emphasize.
 * @returns The RichText emphasis run.
 */
export function em(text: string): { readonly em: string } {
  return { em: text };
}

/**
 * Builds a line-break run that ends the current RichText line.
 *
 * @returns The RichText line-break run.
 */
export function br(): { readonly br: true } {
  return { br: true };
}
