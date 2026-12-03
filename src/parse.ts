/**
 * Unknown-JSON boundary.
 *
 * JSON is parsed into the same canonical value the constructors return. Every
 * rejection carries a stable code and a document path such as
 * {main[0].children[2].id}. Parser errors never leak local constructor paths.
 */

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
  DiagramError,
  JUNCTION_OPERATORS,
  NOTE_PLACES,
  OPERATION_ROLES,
  OPERATION_TONES,
  STACK_TONES,
  fail,
  isRecord,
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

export function parseDiagram(input: unknown): DiagramDoc {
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

// ---------------------------------------------------------------------------
// Diagnostics and path handling
// ---------------------------------------------------------------------------

function at<T>(path: string, build: () => T): T {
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
  if (path === '') {
    return prefix;
  }
  return path.startsWith('[') ? `${prefix}${path}` : `${prefix}.${path}`;
}

function joinPath(base: string, key: string): string {
  return base === '' ? key : `${base}.${key}`;
}

function readRecord(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) {
    fail('field.invalid', path, 'expected an object');
  }
  return value;
}

function readField(record: Record<string, unknown>, key: string, path: string): unknown {
  const keyPath = joinPath(path, key);
  if (!(key in record)) {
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
  const value = record[key];
  if (value === undefined) {
    return [];
  }
  return readArray(value, joinPath(path, key), readItem);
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

// ---------------------------------------------------------------------------
// Flow nodes
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Details and notes
// ---------------------------------------------------------------------------

function parseDetail(value: unknown, path: string): Detail {
  const record = readRecord(value, path);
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

// ---------------------------------------------------------------------------
// Overrides
// ---------------------------------------------------------------------------

function parseOverrides(value: unknown, path: string): Readonly<Record<string, Override>> {
  const record = readRecord(value, path);
  const entries = Object.entries(record).map(([key, rawOverride]): [string, Override] => [
    key,
    readOverride(rawOverride, joinPath(path, key)),
  ]);
  return Object.fromEntries(entries);
}
