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
  readonly id: string;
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
  readonly id: string;
  readonly role: OperationRole;
  readonly label: RichText;
  readonly side?: SideInput;
}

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
  readonly id: string;
  readonly children: NonEmpty<Operation>;
}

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
  readonly id: string;
  readonly tier: StackTier;
  readonly repeat?: { readonly times: number };
  readonly children: NonEmpty<FlowNode>;
}

export function stack(input: StackInput): Stack {
  requireRecord(input);
  const id = readNodeId(input.id, 'id');
  const tier = readEnum(input.tier, STACK_TIERS, 'tier');
  const children = requireNonEmpty(
    input.children.map((child, index) => readFlowNode(child, `children[${index}]`)),
    'children',
  );

  let repeat: { readonly times: number } | undefined;
  if (input.repeat !== undefined) {
    if (!isRecord(input.repeat)) {
      fail('repeat.invalid', 'repeat', 'repeat must be an object with a "times" count');
    }
    const times = readFiniteNumber(input.repeat.times, 'repeat.times');
    if (!Number.isInteger(times) || times < 2) {
      fail('repeat.invalid', 'repeat.times', 'a repeat count must be an integer of at least 2');
    }
    repeat = { times };
  }

  return {
    kind: 'stack',
    id,
    tier,
    ...(repeat !== undefined ? { repeat } : {}),
    children,
  };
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
  readonly id: string;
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
  readonly id: string;
  readonly input: PartInput;
  readonly activation: PartInput;
  readonly gate: PartInput;
  readonly output: PartInput;
}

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
  readonly id: string;
  readonly label: RichText;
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
  readonly id: string;
  readonly router: PartInput;
  readonly shared: MoEExpertInput;
  readonly routed: MoEExpertInput;
}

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
  readonly id: string;
  readonly anchor: string;
  readonly title?: RichText;
  readonly tone: Detail['tone'];
  readonly body: DetailBody;
}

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
  readonly id: string;
  readonly anchor: string;
  readonly position: Note['position'];
  readonly align?: NoteAlign;
  readonly text?: RichText;
  readonly bullets?: NonEmpty<RichText>;
}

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
  readonly title: string;
  readonly accent: string;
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
  readonly id: string;
  readonly title: RichText;
  readonly palette: PaletteInput;
  readonly entrance?: RichText;
  readonly main: NonEmpty<FlowNode>;
  readonly details?: readonly Detail[];
  readonly notes?: readonly Note[];
}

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

export function em(text: string): { readonly em: string } {
  return { em: text };
}

export function br(): { readonly br: true } {
  return { br: true };
}
