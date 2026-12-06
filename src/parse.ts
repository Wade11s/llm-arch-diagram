import type {
  Detail,
  DetailBody,
  DiagramDoc,
  DiagnosticCode,
  FlowNode,
  MoE,
  NonEmpty,
  Note,
  NoteAlign,
  Operation,
  Palette,
  Residual,
  RichText,
  Stack,
  SwiGLU,
} from './model.ts';
import { fail, isNodeId, isRecord, joinPath } from './model.ts';
import type { MoEExpertInput, PartInput } from './author.ts';
import {
  DETAIL_TONES,
  NOTE_ALIGNS,
  NOTE_POSITIONS,
  OPERATION_ROLES,
  STACK_TIERS,
  detail,
  diagram,
  moe,
  note,
  operation,
  readColour,
  readEnum,
  readRichText,
  readText,
  residual,
  stack,
  swiglu,
} from './author.ts';

const MAX_NESTING = 64;

function rejectDeepOrCyclicInput(input: unknown): void {
  type Step =
    | { readonly enter: unknown; readonly path: string; readonly depth: number }
    | { readonly leave: object };

  const steps: Step[] = [{ enter: input, path: '', depth: 0 }];
  const open = new Set<object>();

  while (steps.length > 0) {
    const step = steps.pop();
    if (step === undefined) break;
    if ('leave' in step) {
      open.delete(step.leave);
      continue;
    }
    const { enter, path, depth } = step;
    if (typeof enter !== 'object' || enter === null) continue;
    if (open.has(enter)) {
      fail('field.invalid', path, 'input contains a reference cycle');
    }
    if (depth > MAX_NESTING) {
      fail('field.invalid', path, `input nests deeper than ${MAX_NESTING} levels`);
    }

    open.add(enter);
    steps.push({ leave: enter });
    if (Array.isArray(enter)) {
      for (let index = enter.length - 1; index >= 0; index--) {
        steps.push({ enter: enter[index], path: `${path}[${index}]`, depth: depth + 1 });
      }
      continue;
    }
    const entries = Object.entries(enter);
    for (let index = entries.length - 1; index >= 0; index--) {
      const [key, child] = entries[index] ?? ['', undefined];
      steps.push({ enter: child, path: joinPath(path, key), depth: depth + 1 });
    }
  }
}

export function parseDiagram(input: unknown): DiagramDoc {
  rejectDeepOrCyclicInput(input);
  const root = readRecord(input, '');

  const spec = readText(readField(root, 'spec', ''), 'spec');
  if (spec !== 'llm-arch-diagram/2') {
    fail('spec.unsupported', 'spec', 'expected spec "llm-arch-diagram/2"');
  }

  const id = readText(readField(root, 'id', ''), 'id');
  const title = readRichText(readField(root, 'title', ''), 'title');
  const palette = parsePalette(readField(root, 'palette', ''), 'palette');
  const entrance = readOptional(root, 'entrance', '', (value, path) => readRichText(value, path));
  const main = readNonEmpty(readField(root, 'main', ''), 'main', parseFlowNode);
  const details = readArrayOptional(root, 'details', '', parseDetail);
  const notes = readArrayOptional(root, 'notes', '', parseNote);

  return diagram({
    id,
    title,
    palette,
    ...(entrance !== undefined ? { entrance } : {}),
    main,
    details,
    notes,
  });
}

function readId(value: unknown, path: string): string {
  const text = readText(value, path);
  if (!isNodeId(text)) {
    fail(
      'id.invalid',
      path,
      'id must start with a letter or digit and contain only letters, digits, ".", "_", ":", or "-"',
    );
  }
  return text;
}

function readKind(record: Record<string, unknown>, path: string, expected: string): void {
  const kind = readField(record, 'kind', path);
  if (kind !== expected) {
    fail('kind.invalid', joinPath(path, 'kind'), `expected "${expected}"`);
  }
}

function readRecord(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) {
    fail('field.invalid', path, 'expected an object');
  }
  return value;
}

function readField(record: Record<string, unknown>, key: string, path: string): unknown {
  const keyPath = joinPath(path, key);
  if (!Object.hasOwn(record, key)) {
    fail('field.missing', keyPath, `missing "${key}"`);
  }
  return record[key];
}

type Reader<T> = (value: unknown, path: string) => T;

function readOptional<T>(
  record: Record<string, unknown>,
  key: string,
  path: string,
  read: Reader<T>,
): T | undefined {
  if (!Object.hasOwn(record, key)) {
    return undefined;
  }
  const value = record[key];
  if (value === undefined) {
    return undefined;
  }
  return read(value, joinPath(path, key));
}

function readArray<T>(value: unknown, path: string, readItem: Reader<T>): readonly T[] {
  if (!Array.isArray(value)) {
    fail('field.invalid', path, 'expected an array');
  }
  return value.map((item, index) => readItem(item, `${path}[${index}]`));
}

function readArrayOptional<T>(
  record: Record<string, unknown>,
  key: string,
  path: string,
  readItem: Reader<T>,
): readonly T[] {
  const value = readOptional(record, key, path, (items, itemsPath) =>
    readArray(items, itemsPath, readItem),
  );
  return value ?? [];
}

function readNonEmpty<T>(
  value: unknown,
  path: string,
  readItem: Reader<T>,
  emptyCode: DiagnosticCode = 'children.empty',
): NonEmpty<T> {
  if (!Array.isArray(value)) {
    fail('field.invalid', path, 'expected an array');
  }
  if (value.length === 0) {
    fail(emptyCode, path, 'expected at least one item');
  }
  const items = value.map((item, index) => readItem(item, `${path}[${index}]`));
  const [first, ...rest] = items;
  return [first, ...rest];
}

function parseFlowNode(value: unknown, path: string): FlowNode {
  const record = readRecord(value, path);
  const kind = readField(record, 'kind', path);

  switch (kind) {
    case 'operation':
      return parseOperation(record, path);
    case 'residual':
      return parseResidual(record, path);
    case 'stack':
      return parseStack(record, path);
    default:
      return fail(
        'kind.invalid',
        joinPath(path, 'kind'),
        'expected "operation", "residual", or "stack"',
      );
  }
}

function parseOperation(value: unknown, path: string): Operation {
  const record = readRecord(value, path);
  readKind(record, path, 'operation');
  const id = readId(readField(record, 'id', path), joinPath(path, 'id'));
  const role = readEnum(readField(record, 'role', path), OPERATION_ROLES, joinPath(path, 'role'));
  const label = readRichText(readField(record, 'label', path), joinPath(path, 'label'));
  const side = readOptional(record, 'side', path, parseSide);

  return operation({
    id,
    role,
    label,
    ...(side !== undefined ? { side } : {}),
  });
}

function parseSide(value: unknown, path: string): { readonly id: string; readonly label: RichText } {
  const record = readRecord(value, path);
  return {
    id: readId(readField(record, 'id', path), joinPath(path, 'id')),
    label: readRichText(readField(record, 'label', path), joinPath(path, 'label')),
  };
}

function parseResidual(value: unknown, path: string): Residual {
  const record = readRecord(value, path);
  readKind(record, path, 'residual');
  const id = readId(readField(record, 'id', path), joinPath(path, 'id'));
  const children = readNonEmpty(
    readField(record, 'children', path),
    joinPath(path, 'children'),
    parseOperation,
  );

  return residual({ id, children });
}

function parseStack(value: unknown, path: string): Stack {
  const record = readRecord(value, path);
  readKind(record, path, 'stack');
  const id = readId(readField(record, 'id', path), joinPath(path, 'id'));
  const tier = readEnum(readField(record, 'tier', path), STACK_TIERS, joinPath(path, 'tier'));
  const repeat = readOptional(record, 'repeat', path, parseRepeat);
  const children = readNonEmpty(
    readField(record, 'children', path),
    joinPath(path, 'children'),
    parseFlowNode,
  );

  return stack({
    id,
    tier,
    ...(repeat !== undefined ? { repeat } : {}),
    children,
  });
}

function parseRepeat(value: unknown, path: string): Stack['repeat'] {
  const record = readRecord(value, path);
  const brace = readOptional(record, 'brace', path, (braceValue, bracePath) => {
    if (typeof braceValue !== 'boolean') {
      fail('field.invalid', bracePath, 'brace must be a boolean');
    }
    return braceValue as boolean;
  });
  const label = readOptional(record, 'label', path, (labelValue, labelPath) => {
    const runs = readRichText(labelValue, labelPath);
    if (runs.some((run) => typeof run === 'object' && 'br' in run)) {
      fail('field.invalid', labelPath, 'a repeat label is one line; remove br()');
    }
    return runs;
  });
  if (brace !== true && label === undefined) {
    fail('repeat.invalid', path, 'repeat needs a brace, a label, or both');
  }
  return {
    ...(brace === undefined ? {} : { brace }),
    ...(label === undefined ? {} : { label }),
  };
}

function parseDetail(value: unknown, path: string): Detail {
  const record = readRecord(value, path);
  readKind(record, path, 'detail');
  const id = readId(readField(record, 'id', path), joinPath(path, 'id'));
  const anchor = readId(readField(record, 'anchor', path), joinPath(path, 'anchor'));
  const tone = readEnum(readField(record, 'tone', path), DETAIL_TONES, joinPath(path, 'tone'));
  const title = readOptional(record, 'title', path, (text, titlePath) =>
    readRichText(text, titlePath),
  );
  const body = parseDetailBody(readField(record, 'body', path), joinPath(path, 'body'));

  return detail({
    id,
    anchor,
    tone,
    ...(title !== undefined ? { title } : {}),
    body,
  });
}

function parseDetailBody(value: unknown, path: string): DetailBody {
  const record = readRecord(value, path);
  const kind = readField(record, 'kind', path);

  switch (kind) {
    case 'swiglu':
      return parseSwiGLU(record, path);
    case 'moe':
      return parseMoE(record, path);
    default:
      return fail('kind.invalid', joinPath(path, 'kind'), 'expected "swiglu" or "moe"');
  }
}

function parsePart(value: unknown, path: string): PartInput {
  const record = readRecord(value, path);
  return {
    id: readId(readField(record, 'id', path), joinPath(path, 'id')),
    label: readRichText(readField(record, 'label', path), joinPath(path, 'label')),
  };
}

function parseSwiGLU(record: Record<string, unknown>, path: string): SwiGLU {
  return swiglu({
    id: readId(readField(record, 'id', path), joinPath(path, 'id')),
    input: parsePart(readField(record, 'input', path), joinPath(path, 'input')),
    activation: parsePart(readField(record, 'activation', path), joinPath(path, 'activation')),
    gate: parsePart(readField(record, 'gate', path), joinPath(path, 'gate')),
    output: parsePart(readField(record, 'output', path), joinPath(path, 'output')),
  });
}

function parseMoE(record: Record<string, unknown>, path: string): MoE {
  return moe({
    id: readId(readField(record, 'id', path), joinPath(path, 'id')),
    router: parsePart(readField(record, 'router', path), joinPath(path, 'router')),
    shared: parseExpert(readField(record, 'shared', path), joinPath(path, 'shared')),
    routed: parseExpert(readField(record, 'routed', path), joinPath(path, 'routed')),
  });
}

function parseExpert(value: unknown, path: string): MoEExpertInput {
  const record = readRecord(value, path);
  return {
    id: readId(readField(record, 'id', path), joinPath(path, 'id')),
    label: readRichText(readField(record, 'label', path), joinPath(path, 'label')),
    badge: readText(readField(record, 'badge', path), joinPath(path, 'badge')),
  };
}

function parseNote(value: unknown, path: string): Note {
  const record = readRecord(value, path);
  readKind(record, path, 'note');
  const id = readId(readField(record, 'id', path), joinPath(path, 'id'));
  const anchor = readId(readField(record, 'anchor', path), joinPath(path, 'anchor'));
  const position = readEnum(
    readField(record, 'position', path),
    NOTE_POSITIONS,
    joinPath(path, 'position'),
  );
  const align = readOptional(record, 'align', path, (value, alignPath) =>
    readEnum<NoteAlign>(value, NOTE_ALIGNS, alignPath),
  );
  const text = readOptional(record, 'text', path, (value, textPath) =>
    readRichText(value, textPath),
  );
  const bullets = readOptional(record, 'bullets', path, (value, bulletsPath) =>
    readNonEmpty(value, bulletsPath, readRichText, 'field.invalid'),
  );
  if (text === undefined && bullets === undefined) {
    fail('field.missing', joinPath(path, 'text'), 'a note needs text, bullets, or both');
  }

  return note({
    id,
    anchor,
    position,
    ...(align !== undefined ? { align } : {}),
    ...(text !== undefined ? { text } : {}),
    ...(bullets !== undefined ? { bullets } : {}),
  });
}

function parsePalette(value: unknown, path: string): Palette {
  const record = readRecord(value, path);
  return {
    title: readColour(readField(record, 'title', path), joinPath(path, 'title')),
    accent: readColour(readField(record, 'accent', path), joinPath(path, 'accent')),
    repeat: readColour(readField(record, 'repeat', path), joinPath(path, 'repeat')),
  };
}
