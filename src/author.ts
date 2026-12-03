import type {
  Accent,
  Detail,
  DetailBody,
  DiagramDoc,
  FlowNode,
  Junction,
  MoE,
  NodeId,
  NonEmpty,
  Note,
  Operation,
  OperationRole,
  Override,
  Residual,
  RichRun,
  RichText,
  Row,
  Side,
  Stack,
  StackTone,
  SwiGLU,
  Tone,
} from './model.ts';
import {
  ACCENTS,
  DETAIL_TONES,
  JUNCTION_OPERATORS,
  NOTE_PLACES,
  OPERATION_ROLES,
  OPERATION_TONES,
  STACK_TONES,
  at,
  fail,
  isRecord,
} from './model.ts';
import { isNodeId } from './model.ts';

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

export function readFiniteNumber(
  value: unknown,
  path: string,
  code: 'field.invalid' | 'override.invalid' = 'field.invalid',
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(code, path, 'expected a finite number');
  }
  return value;
}

export function readText(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail('field.invalid', path, 'expected a non-empty string');
  }
  return value;
}

/**
 * Validate rich text runs and return a normalized copy. Runs are plain text,
 * emphasis, or a line break; anything else is rejected with its run path.
 */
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

export function readOverride(value: unknown, path: string): Override {
  if (!isRecord(value)) {
    fail('override.invalid', path, 'an override must be an object');
  }

  switch (value.kind) {
    case 'nudge':
      return {
        kind: 'nudge',
        dx: readFiniteNumber(value.dx, `${path}.dx`, 'override.invalid'),
        dy: readFiniteNumber(value.dy, `${path}.dy`, 'override.invalid'),
      };
    case 'size': {
      const width = readFiniteNumber(value.width, `${path}.width`, 'override.invalid');
      const height = readFiniteNumber(value.height, `${path}.height`, 'override.invalid');
      if (width <= 0 || height <= 0) {
        fail('override.invalid', path, 'a size override must be positive');
      }
      return { kind: 'size', width, height };
    }
    default:
      return fail('override.invalid', `${path}.kind`, 'expected "nudge" or "size"');
  }
}

function requireNonEmpty<T>(value: readonly T[], path: string): NonEmpty<T> {
  if (value.length === 0) {
    fail('children.empty', path, 'expected at least one item');
  }
  return [value[0], ...value.slice(1)];
}

function readRichTextList(value: NonEmpty<RichText>, path: string): NonEmpty<RichText> {
  if (value.length === 0) {
    fail('field.invalid', path, 'expected at least one item');
  }
  const items = value.map((text, index) => readRichText(text, `${path}[${index}]`));
  const [first, ...rest] = items;
  return [first, ...rest];
}

export interface OperationInput {
  readonly id: string;
  readonly role: OperationRole;
  readonly label: RichText;
  readonly tone?: Tone;
  readonly side?: { readonly id: string; readonly label: RichText };
}

export function operation(input: OperationInput): Operation {
  const id = readNodeId(input.id, 'id');
  const role = readEnum(input.role, OPERATION_ROLES, 'role');
  const label = readRichText(input.label, 'label');
  const tone = input.tone === undefined ? undefined : readEnum(input.tone, OPERATION_TONES, 'tone');

  let side: Side | undefined;
  if (input.side !== undefined) {
    side = readSide(input.side, 'side');
  }

  return {
    kind: 'operation',
    id,
    role,
    label,
    ...(tone !== undefined ? { tone } : {}),
    ...(side !== undefined ? { side } : {}),
  };
}

export interface SideInput {
  readonly id: string;
  readonly label: RichText;
}

export function readSide(input: SideInput, path: string): Side {
  if (!isRecord(input)) {
    fail('field.invalid', path, 'expected an object');
  }
  return {
    id: readNodeId(input.id, `${path}.id`),
    label: readRichText(input.label, `${path}.label`),
  };
}

export interface JunctionInput {
  readonly id: string;
  readonly operator: Junction['operator'];
}

export function junction(input: JunctionInput): Junction {
  return {
    kind: 'junction',
    id: readNodeId(input.id, 'id'),
    operator: readEnum(input.operator, JUNCTION_OPERATORS, 'operator'),
  };
}

export interface RowInput {
  readonly id: string;
  readonly children: NonEmpty<Operation | Junction>;
}

export function row(input: RowInput): Row {
  return {
    kind: 'row',
    id: readNodeId(input.id, 'id'),
    children: requireNonEmpty(input.children, 'children'),
  };
}

export interface ResidualInput {
  readonly id: string;
  readonly children: NonEmpty<Operation>;
}

export function residual(input: ResidualInput): Residual {
  return {
    kind: 'residual',
    id: readNodeId(input.id, 'id'),
    children: requireNonEmpty(input.children, 'children'),
  };
}

export interface StackInput {
  readonly id: string;
  readonly tone: StackTone;
  readonly repeat?: { readonly times: number };
  readonly children: NonEmpty<FlowNode>;
}

export function stack(input: StackInput): Stack {
  const id = readNodeId(input.id, 'id');
  const tone = readEnum(input.tone, STACK_TONES, 'tone');
  const children = requireNonEmpty(input.children, 'children');

  let repeat: { readonly times: number } | undefined;
  if (input.repeat !== undefined) {
    if (!isRecord(input.repeat)) {
      fail('repeat.invalid', 'repeat', 'repeat must be an object with a "times" count');
    }
    const times = readFiniteNumber(input.repeat.times, 'repeat.times', 'field.invalid');
    if (!Number.isInteger(times) || times < 2) {
      fail('repeat.invalid', 'repeat.times', 'a repeat count must be an integer of at least 2');
    }
    repeat = { times };
  }

  return {
    kind: 'stack',
    id,
    tone,
    ...(repeat !== undefined ? { repeat } : {}),
    children,
  };
}

export interface SwiGLUInput {
  readonly input: RichText;
  readonly activation: RichText;
  readonly gate: RichText;
  readonly output: RichText;
}

export function swiglu(input: SwiGLUInput): SwiGLU {
  return {
    kind: 'swiglu',
    input: readRichText(input.input, 'input'),
    activation: readRichText(input.activation, 'activation'),
    gate: readRichText(input.gate, 'gate'),
    output: readRichText(input.output, 'output'),
  };
}

export interface MoEInput {
  readonly router: RichText;
  readonly shared: { readonly label: RichText; readonly badge: string };
  readonly routed: { readonly label: RichText; readonly badge: string };
}

export function moe(input: MoEInput): MoE {
  return {
    kind: 'moe',
    router: readRichText(input.router, 'router'),
    shared: readMoEBranch(input.shared, 'shared'),
    routed: readMoEBranch(input.routed, 'routed'),
  };
}

function readMoEBranch(
  input: MoE['shared'],
  path: string,
): { readonly label: RichText; readonly badge: string } {
  if (!isRecord(input)) {
    fail('field.invalid', path, 'expected an object');
  }
  return {
    label: readRichText(input.label, `${path}.label`),
    badge: readText(input.badge, `${path}.badge`),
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

  return at(path, () => {
    switch (value.kind) {
      case 'stack':
        return stack(value);
      case 'swiglu':
        return swiglu(value);
      case 'moe':
        return moe(value);
      default: {
        const _exhaustive: never = value;
        return fail(
          'kind.invalid',
          `${path}.kind`,
          `unknown detail body kind: ${String(_exhaustive)}`,
        );
      }
    }
  });
}

export interface NoteInput {
  readonly id: string;
  readonly anchor?: string;
  readonly place: Note['place'];
  readonly text?: RichText;
  readonly bullets?: NonEmpty<RichText>;
}

export function note(input: NoteInput): Note {
  const id = readNodeId(input.id, 'id');
  const anchor = input.anchor === undefined ? undefined : readNodeId(input.anchor, 'anchor');
  const place = readEnum(input.place, NOTE_PLACES, 'place');
  const text = input.text === undefined ? undefined : readRichText(input.text, 'text');
  const bullets =
    input.bullets === undefined ? undefined : readRichTextList(input.bullets, 'bullets');

  return {
    kind: 'note',
    id,
    ...(anchor !== undefined ? { anchor } : {}),
    place,
    ...(text !== undefined ? { text } : {}),
    ...(bullets !== undefined ? { bullets } : {}),
  };
}

export interface DiagramInput {
  readonly id: string;
  readonly title: RichText;
  readonly accent: Accent;
  readonly width?: number;
  readonly entrance?: RichText;
  readonly main: NonEmpty<FlowNode>;
  readonly details?: readonly Detail[];
  readonly notes?: readonly Note[];
  readonly overrides?: Readonly<Record<string, Override>>;
}

export function diagram(input: DiagramInput): DiagramDoc {
  const id = readNodeId(input.id, 'id');
  const title = readRichText(input.title, 'title');
  const accent = readEnum(input.accent, ACCENTS, 'accent');

  let width: number | undefined;
  if (input.width !== undefined) {
    width = readFiniteNumber(input.width, 'width');
    if (!Number.isInteger(width) || width <= 0) {
      fail('field.invalid', 'width', 'width must be a positive integer');
    }
  }

  const entrance = input.entrance === undefined ? undefined : readRichText(input.entrance, 'entrance');
  const main = requireNonEmpty(input.main, 'main');
  const details = readList(input.details, 'details');
  const notes = readList(input.notes, 'notes');
  const overrideSource = input.overrides === undefined ? {} : input.overrides;

  if (!isRecord(overrideSource)) {
    fail('field.invalid', 'overrides', 'overrides must be an object keyed by node id');
  }

  const declared = new Map<string, string>();
  const anchors = new Map<string, string>();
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
    requireAnchor(declared, anchors, entry.anchor, path);
  });
  notes.forEach((entry, index) => {
    if (entry.anchor !== undefined) {
      requireAnchor(declared, anchors, entry.anchor, `notes[${index}].anchor`);
    }
  });

  const overrideEntries: [string, Override][] = [];
  for (const [key, rawOverride] of Object.entries(overrideSource)) {
    const path = `overrides.${key}`;
    if (!declared.has(key)) {
      fail('override.unknown', path, `override target "${key}" does not exist`);
    }
    overrideEntries.push([key, readOverride(rawOverride, path)]);
  }

  return {
    spec: 'atlas-diagram/1',
    id,
    title,
    accent,
    ...(width !== undefined ? { width } : {}),
    ...(entrance !== undefined ? { entrance } : {}),
    main,
    details,
    notes,
    overrides: Object.fromEntries(overrideEntries),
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
  declared: ReadonlyMap<string, string>,
  anchors: ReadonlyMap<string, string>,
  anchor: NodeId,
  path: string,
): void {
  if (anchors.has(anchor)) return;
  if (!declared.has(anchor)) {
    fail('anchor.unknown', path, `anchor "${anchor}" does not exist in this document`);
  }
  fail(
    'anchor.invalid',
    path,
    `anchor "${anchor}" is not a main-column node or detail panel`,
  );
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
    case 'junction':
      return;
    case 'row':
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
  if (entry.body.kind === 'stack') {
    collectBodyIds(entry.body, `${path}.body`, declared);
  }
}

/** Detail-body ids are addressable by overrides but never by an anchor. */
function collectBodyIds(node: FlowNode, path: string, declared: Map<string, string>): void {
  claimId(declared, node.id, `${path}.id`);

  switch (node.kind) {
    case 'operation':
      if (node.side !== undefined) {
        claimId(declared, node.side.id, `${path}.side.id`);
      }
      return;
    case 'junction':
      return;
    case 'row':
    case 'residual':
    case 'stack':
      node.children.forEach((child, index) => {
        collectBodyIds(child, `${path}.children[${index}]`, declared);
      });
      return;
    default: {
      const _exhaustive: never = node;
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
