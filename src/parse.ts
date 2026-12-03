import type {
  Detail,
  DetailBody,
  DiagramDoc,
  DiagnosticCode,
  FlowNode,
  Junction,
  MoE,
  NonEmpty,
  Note,
  Operation,
  Override,
  Residual,
  RichText,
  Row,
  Stack,
  SwiGLU,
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
  joinPath,
} from './model.ts';
import {
  detail,
  diagram,
  junction,
  moe,
  note,
  operation,
  readEnum,
  readFiniteNumber,
  readOverride,
  readRichText,
  readText,
  residual,
  row,
  stack,
  swiglu,
} from './author.ts';

/** Object levels an authoring document may nest before the parser refuses it. */
const MAX_NESTING = 64;

/**
 * Reject a document that is too deep or contains a reference cycle, before the
 * recursive readers run. The walk is iterative, so a hostile input can never
 * surface as a raw RangeError.
 */
function preflight(input: unknown): void {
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
  preflight(input);
  const root = readRecord(input, '');

  const spec = readText(readField(root, 'spec', ''), 'spec');
  if (spec !== 'atlas-diagram/1') {
    fail('spec.unsupported', 'spec', 'expected spec "atlas-diagram/1"');
  }

  const id = readText(readField(root, 'id', ''), 'id');
  const title = readRichText(readField(root, 'title', ''), 'title');
  const accent = readEnum(readField(root, 'accent', ''), ACCENTS, 'accent');
  const width = readOptional(root, 'width', '', (value, path) => readCount(value, path));
  const entrance = readOptional(root, 'entrance', '', (value, path) => readRichText(value, path));
  const main = readNonEmpty(readField(root, 'main', ''), 'main', parseFlowNode);
  const details = readArrayOptional(root, 'details', '', parseDetail);
  const notes = readArrayOptional(root, 'notes', '', parseNote);
  const overrides = readOptional(root, 'overrides', '', parseOverrides) ?? {};

  return diagram({
    id,
    title,
    accent,
    ...(width !== undefined ? { width } : {}),
    ...(entrance !== undefined ? { entrance } : {}),
    main,
    details,
    notes,
    overrides,
  });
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

function readCount(value: unknown, path: string): number {
  const count = readFiniteNumber(value, path);
  if (!Number.isInteger(count) || count <= 0) {
    fail('field.invalid', path, 'expected a positive integer');
  }
  return count;
}

function parseFlowNode(value: unknown, path: string): FlowNode {
  const record = readRecord(value, path);
  const kind = readField(record, 'kind', path);

  switch (kind) {
    case 'operation':
      return parseOperation(record, path);
    case 'junction':
      return parseJunction(record, path);
    case 'row':
      return parseRow(record, path);
    case 'residual':
      return parseResidual(record, path);
    case 'stack':
      return parseStack(record, path);
    default:
      return fail(
        'kind.invalid',
        joinPath(path, 'kind'),
        'expected "operation", "junction", "row", "residual", or "stack"',
      );
  }
}

function parseOperation(value: unknown, path: string): Operation {
  const record = readRecord(value, path);
  readKind(record, path, 'operation');
  const id = readText(readField(record, 'id', path), joinPath(path, 'id'));
  const role = readEnum(readField(record, 'role', path), OPERATION_ROLES, joinPath(path, 'role'));
  const label = readRichText(readField(record, 'label', path), joinPath(path, 'label'));
  const tone = readOptional(record, 'tone', path, (value, tonePath) =>
    readEnum(value, OPERATION_TONES, tonePath),
  );
  const side = readOptional(record, 'side', path, parseSide);

  return at(path, () =>
    operation({
      id,
      role,
      label,
      ...(tone !== undefined ? { tone } : {}),
      ...(side !== undefined ? { side } : {}),
    }),
  );
}

function parseSide(
  value: unknown,
  path: string,
): { readonly id: string; readonly label: RichText } {
  const record = readRecord(value, path);
  return {
    id: readText(readField(record, 'id', path), joinPath(path, 'id')),
    label: readRichText(readField(record, 'label', path), joinPath(path, 'label')),
  };
}

function parseJunction(value: unknown, path: string): Junction {
  const record = readRecord(value, path);
  const id = readText(readField(record, 'id', path), joinPath(path, 'id'));
  const operator = readEnum(
    readField(record, 'operator', path),
    JUNCTION_OPERATORS,
    joinPath(path, 'operator'),
  );

  return at(path, () => junction({ id, operator }));
}

function parseRow(value: unknown, path: string): Row {
  const record = readRecord(value, path);
  const id = readText(readField(record, 'id', path), joinPath(path, 'id'));
  const children = readNonEmpty(
    readField(record, 'children', path),
    joinPath(path, 'children'),
    parseRowChild,
  );

  return at(path, () => row({ id, children }));
}

function parseRowChild(value: unknown, path: string): Operation | Junction {
  const record = readRecord(value, path);
  const kind = readField(record, 'kind', path);

  switch (kind) {
    case 'operation':
      return parseOperation(record, path);
    case 'junction':
      return parseJunction(record, path);
    default:
      return fail('kind.invalid', joinPath(path, 'kind'), 'a row child must be an operation or junction');
  }
}

function parseResidual(value: unknown, path: string): Residual {
  const record = readRecord(value, path);
  const id = readText(readField(record, 'id', path), joinPath(path, 'id'));
  const children = readNonEmpty(
    readField(record, 'children', path),
    joinPath(path, 'children'),
    parseOperation,
  );

  return at(path, () => residual({ id, children }));
}

function parseStack(value: unknown, path: string): Stack {
  const record = readRecord(value, path);
  const id = readText(readField(record, 'id', path), joinPath(path, 'id'));
  const tone = readEnum(readField(record, 'tone', path), STACK_TONES, joinPath(path, 'tone'));
  const repeat = readOptional(record, 'repeat', path, parseRepeat);
  const children = readNonEmpty(
    readField(record, 'children', path),
    joinPath(path, 'children'),
    parseFlowNode,
  );

  return at(path, () =>
    stack({
      id,
      tone,
      ...(repeat !== undefined ? { repeat } : {}),
      children,
    }),
  );
}

function parseRepeat(value: unknown, path: string): { readonly times: number } {
  const record = readRecord(value, path);
  return {
    times: readFiniteNumber(readField(record, 'times', path), joinPath(path, 'times')),
  };
}

function parseDetail(value: unknown, path: string): Detail {
  const record = readRecord(value, path);
  readKind(record, path, 'detail');
  const id = readText(readField(record, 'id', path), joinPath(path, 'id'));
  const anchor = readText(readField(record, 'anchor', path), joinPath(path, 'anchor'));
  const tone = readEnum(readField(record, 'tone', path), DETAIL_TONES, joinPath(path, 'tone'));
  const title = readOptional(record, 'title', path, (text, titlePath) =>
    readRichText(text, titlePath),
  );
  const body = parseDetailBody(readField(record, 'body', path), joinPath(path, 'body'));

  return at(path, () =>
    detail({
      id,
      anchor,
      tone,
      ...(title !== undefined ? { title } : {}),
      body,
    }),
  );
}

function parseDetailBody(value: unknown, path: string): DetailBody {
  const record = readRecord(value, path);
  const kind = readField(record, 'kind', path);

  switch (kind) {
    case 'stack':
      return parseStack(record, path);
    case 'swiglu':
      return parseSwiGLU(record, path);
    case 'moe':
      return parseMoE(record, path);
    default:
      return fail(
        'kind.invalid',
        joinPath(path, 'kind'),
        'expected "stack", "swiglu", or "moe"',
      );
  }
}

function parseSwiGLU(record: Record<string, unknown>, path: string): SwiGLU {
  const input = readRichText(readField(record, 'input', path), joinPath(path, 'input'));
  const activation = readRichText(
    readField(record, 'activation', path),
    joinPath(path, 'activation'),
  );
  const gate = readRichText(readField(record, 'gate', path), joinPath(path, 'gate'));
  const output = readRichText(readField(record, 'output', path), joinPath(path, 'output'));

  return swiglu({ input, activation, gate, output });
}

function parseMoE(record: Record<string, unknown>, path: string): MoE {
  const router = readRichText(readField(record, 'router', path), joinPath(path, 'router'));
  const shared = parseMoEBranch(readField(record, 'shared', path), joinPath(path, 'shared'));
  const routed = parseMoEBranch(readField(record, 'routed', path), joinPath(path, 'routed'));

  return moe({ router, shared, routed });
}

function parseMoEBranch(
  value: unknown,
  path: string,
): { readonly label: RichText; readonly badge: string } {
  const record = readRecord(value, path);
  return {
    label: readRichText(readField(record, 'label', path), joinPath(path, 'label')),
    badge: readText(readField(record, 'badge', path), joinPath(path, 'badge')),
  };
}

function parseNote(value: unknown, path: string): Note {
  const record = readRecord(value, path);
  readKind(record, path, 'note');
  const id = readText(readField(record, 'id', path), joinPath(path, 'id'));
  const anchor = readOptional(record, 'anchor', path, (text, anchorPath) =>
    readText(text, anchorPath),
  );
  const place = readEnum(readField(record, 'place', path), NOTE_PLACES, joinPath(path, 'place'));
  const text = readOptional(record, 'text', path, (value, textPath) =>
    readRichText(value, textPath),
  );
  const bullets = readOptional(record, 'bullets', path, (value, bulletsPath) =>
    readNonEmpty(value, bulletsPath, readRichText, 'field.invalid'),
  );

  return at(path, () =>
    note({
      id,
      ...(anchor !== undefined ? { anchor } : {}),
      place,
      ...(text !== undefined ? { text } : {}),
      ...(bullets !== undefined ? { bullets } : {}),
    }),
  );
}

function parseOverrides(value: unknown, path: string): Readonly<Record<string, Override>> {
  const record = readRecord(value, path);
  const entries = Object.entries(record).map(([key, rawOverride]): [string, Override] => [
    key,
    readOverride(rawOverride, joinPath(path, key)),
  ]);
  return Object.fromEntries(entries);
}
