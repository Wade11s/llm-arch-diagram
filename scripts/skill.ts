import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const AUTHOR = join(ROOT, 'src', 'author.ts');
const MODEL = join(ROOT, 'src', 'model.ts');
const SKILL_DIR = join(ROOT, 'skills', 'draw-llm-architecture');
const CONSTRUCTORS = join(SKILL_DIR, 'references', 'constructors.md');
const RICH_TEXT = join(SKILL_DIR, 'references', 'rich-text.md');
const SKILL = join(SKILL_DIR, 'SKILL.md');

const CONSTRUCTOR_ORDER = [
  'diagram',
  'operation',
  'residual',
  'stack',
  'detail',
  'note',
  'swiglu',
  'moe',
] as const;

const RICH_TEXT_ORDER = ['em', 'br'] as const;

const TYPES_PRINTED_AS_SHAPE = new Set([
  'OperationRole',
  'StackTier',
  'NotePosition',
  'NoteAlign',
  'DetailBody',
  'PaletteInput',
  'SideInput',
  'PartInput',
  'MoEExpertInput',
]);

const EXAMPLES: Readonly<Record<string, string>> = {
  em: "em('128k')",
  br: 'br()',
};

interface Field {
  readonly name: string;
  readonly optional: boolean;
  readonly type: string;
  readonly doc: string;
}

type Declaration =
  | { readonly kind: 'interface'; readonly fields: readonly Field[]; readonly unread: readonly string[]; readonly doc: string }
  | { readonly kind: 'alias'; readonly type: string; readonly doc: string };

interface Param {
  readonly name: string;
  readonly type: string;
  readonly optional: boolean;
  readonly doc: string;
}

interface FunctionDoc {
  readonly name: string;
  readonly params: readonly Param[];
  readonly returns: string;
  readonly summary: string;
  readonly paramDocs: ReadonlyMap<string, string>;
  readonly returnDoc: string;
}

function read(file: string): string {
  return readFileSync(file, 'utf8');
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function docBefore(source: string, index: number): string {
  const head = source.slice(0, index).replace(/\s+$/, '');
  if (!head.endsWith('*/')) return '';
  const start = head.lastIndexOf('/**');
  if (start < 0) return '';
  return head.slice(start, head.length);
}

function readDoc(block: string): { summary: string; tags: ReadonlyMap<string, string> } {
  const body = block
    .replace(/^\/\*\*/, '')
    .replace(/\*\/$/, '')
    .split('\n')
    .map((line) => line.replace(/^\s*\*\s?/, ''))
    .join('\n');
  const [summaryPart, ...rest] = body.split(/\n\s*@/);
  const tags = new Map<string, string>();
  for (const tag of rest) {
    const match = /^([\w-]+)\s+([\s\S]*)$/.exec(tag.trim());
    if (match !== null) tags.set(`${match[1]}`, collapse(match[2]));
  }
  return { summary: collapse(summaryPart), tags };
}

function parseFields(body: string): { readonly fields: readonly Field[]; readonly unread: readonly string[] } {
  const fields: Field[] = [];
  const unread: string[] = [];
  let pending = '';
  let inDoc = false;
  for (const line of body.split('\n')) {
    const text = line.trim();
    if (inDoc) {
      pending += `\n${text}`;
      if (text.includes('*/')) inDoc = false;
      continue;
    }
    if (text.startsWith('/**')) {
      pending = text;
      if (!text.includes('*/')) inDoc = true;
      continue;
    }
    const field = /^readonly (\w+)(\?)?: (.+);$/.exec(text);
    if (field === null) {
      if (text !== '') unread.push(text);
      continue;
    }
    fields.push({
      name: field[1] ?? '',
      optional: field[2] === '?',
      type: field[3] ?? '',
      doc: pending === '' ? '' : readDoc(pending).summary,
    });
    pending = '';
  }
  return { fields, unread };
}

function matchingBrace(source: string, open: number): number {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  throw new Error(`unbalanced brace at ${String(open)}`);
}

function aliasType(source: string, start: number): string {
  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{' || char === '(' || char === '<') depth += 1;
    if (char === '}' || char === ')' || char === '>') depth -= 1;
    if (char === ';' && depth === 0) return collapse(source.slice(start, index));
  }
  throw new Error(`unterminated type alias at ${String(start)}`);
}

function parseDeclarations(source: string): Map<string, Declaration> {
  const declarations = new Map<string, Declaration>();
  const pattern = /export (interface|type) (\w+)/g;
  for (let match = pattern.exec(source); match !== null; match = pattern.exec(source)) {
    const kind = match[1];
    const name = match[2] ?? '';
    const doc = readDoc(docBefore(source, match.index)).summary;
    if (kind === 'interface') {
      const open = source.indexOf('{', match.index);
      const close = matchingBrace(source, open);
      declarations.set(name, { kind: 'interface', ...parseFields(source.slice(open + 1, close)), doc });
    } else {
      const equals = source.indexOf('=', match.index);
      declarations.set(name, { kind: 'alias', type: aliasType(source, equals + 1), doc });
    }
  }
  return declarations;
}

function parseFunctionLine(line: string): { name: string; params: string; returns: string } | null {
  const match = /^export function (\w+)\(([^)]*)\): (.+) \{$/.exec(line.trim());
  if (match === null) return null;
  return { name: match[1] ?? '', params: match[2] ?? '', returns: match[3] ?? '' };
}

function parseParams(text: string): { name: string; type: string; optional: boolean }[] {
  if (text.trim() === '') return [];
  return text.split(',').map((part) => {
    const match = /^\s*(\w+)(\?)?: (.+)$/.exec(part);
    if (match === null) throw new Error(`unreadable parameter ${JSON.stringify(part)}`);
    return { name: match[1] ?? '', type: match[3] ?? '', optional: match[2] === '?' };
  });
}

function functionDocs(source: string): Map<string, FunctionDoc> {
  const docs = new Map<string, FunctionDoc>();
  let offset = 0;
  for (const line of source.split('\n')) {
    const parsed = parseFunctionLine(line);
    if (parsed !== null) {
      const block = docBefore(source, offset);
      const { summary, tags } = readDoc(block);
      const params = parseParams(parsed.params);
      const paramDocs = new Map<string, string>();
      for (const [tag, text] of tags) {
        if (!tag.startsWith('param')) continue;
        const [name, ...rest] = text.split(' ');
        paramDocs.set(name ?? '', rest.join(' '));
      }
      docs.set(parsed.name, {
        name: parsed.name,
        params: params.map((param) => ({ ...param, doc: paramDocs.get(param.name) ?? '' })),
        returns: collapse(parsed.returns),
        summary,
        paramDocs,
        returnDoc: tags.get('returns') ?? '',
      });
    }
    offset += line.length + 1;
  }
  return docs;
}

function renderType(text: string, declarations: ReadonlyMap<string, Declaration>, depth = 0): string {
  const value = collapse(text);
  if (depth > 4) return value;
  const indexed = /^(\w+)\['(\w+)'\]$/.exec(value);
  if (indexed !== null) {
    const declaration = declarations.get(indexed[1] ?? '');
    if (declaration?.kind !== 'interface') return value;
    const field = declaration.fields.find((entry) => entry.name === indexed[2]);
    return field === undefined ? value : renderType(field.type, declarations, depth + 1);
  }
  if (/^[A-Za-z_]\w*$/.test(value) && TYPES_PRINTED_AS_SHAPE.has(value)) {
    const declaration = declarations.get(value);
    if (declaration === undefined) throw new Error(`cannot expand unknown type ${value}`);
    if (declaration.kind === 'alias') return collapse(declaration.type).replace(/^\|\s*/, '');
    return `{${declaration.fields
      .map((field) => `${field.name}: ${renderType(field.type, declarations, depth + 1)}`)
      .join(', ')}}`;
  }
  if (value.startsWith('{')) {
    return value.replace(/\breadonly\s+/g, '').replace(/^\{\s*/, '{').replace(/\s*\}$/, '}');
  }
  return value;
}

function constructorNames(author: string): string[] {
  const names: string[] = [];
  for (const line of author.split('\n')) {
    const parsed = parseFunctionLine(line);
    if (parsed === null) continue;
    if (/^input: \w+Input$/.test(parsed.params.trim())) names.push(parsed.name);
  }
  return names;
}

function renderConstructors(
  docs: ReadonlyMap<string, FunctionDoc>,
  declarations: ReadonlyMap<string, Declaration>,
): string {
  const out: string[] = [];
  out.push('# Scene constructors');
  out.push('');
  out.push(
    'All constructors come from `llm-arch-diagram`. Every label is a `RichText` array of strings, `em(text)` runs, and `br()` line breaks. Use [rich text](rich-text.md) for the two run builders.',
  );
  out.push('');
  out.push('```ts');
  out.push(
    `import { ${CONSTRUCTOR_ORDER.join(', ')} } from 'llm-arch-diagram';`,
  );
  out.push('```');
  out.push('');
  out.push('## Rules');
  out.push('');
  out.push('- Name what the model does with `operation`, `stack`, `residual`, and `detail`. The role and the measured label decide every size.');
  out.push('- Give the document, every node, and every detail part a stable id. Main nodes, stack panels, side boxes, detail panels, and detail parts can be anchors. Note ids and detail body ids are not anchors.');
  out.push('- Do not write a canvas width, a pixel position, HTML, or SVG. The scene API has no width, per-node tone, override, row, or operator escape hatch.');
  out.push('');
  for (const name of CONSTRUCTOR_ORDER) {
    const doc = docs.get(name);
    if (doc === undefined) throw new Error(`src/author.ts has no exported function ${name}`);
    const param = doc.params[0];
    if (param === undefined) throw new Error(`${name} takes no input`);
    const input = declarations.get(param.type);
    if (input?.kind !== 'interface') {
      throw new Error(`${param.type} must be an exported interface in src/author.ts`);
    }
    out.push(`## ${name}`);
    out.push('');
    out.push(doc.summary);
    out.push('');
    for (const field of input.fields) {
      if (field.doc === '') throw new Error(`${param.type}.${field.name} needs a JSDoc summary`);
      const required = field.optional ? '' : ' **(required)**';
      out.push(
        `- \`${field.name}\`: \`${renderType(field.type, declarations)}\`${required} - ${field.doc}`,
      );
    }
    out.push('');
  }
  return `${out.join('\n').trimEnd()}\n`;
}

function renderRichText(docs: ReadonlyMap<string, FunctionDoc>): string {
  const out: string[] = [];
  out.push('# Format rich text');
  out.push('');
  out.push(
    'A `RichText` is a `readonly RichRun[]`. A run is a string, `{ em: text }`, or `{ br: true }`. Use `em(text)` for accent content and `br()` for a deliberate line break, inside any label, note, or title.',
  );
  out.push('');
  for (const name of RICH_TEXT_ORDER) {
    const doc = docs.get(name);
    if (doc === undefined) throw new Error(`src/author.ts has no exported function ${name}`);
    out.push(`## ${name}`);
    out.push('');
    out.push(doc.summary);
    out.push('');
    for (const param of doc.params) {
      out.push(`- \`${param.name}\`: \`${param.type}\` - ${param.doc}`);
    }
    if (doc.params.length > 0) out.push('');
    out.push(
      `Returns \`${doc.returns}\`${doc.returnDoc === '' ? '' : ` - ${doc.returnDoc}`}`,
    );
    out.push('');
    out.push(`\`${EXAMPLES[name] ?? name}\``);
    out.push('');
  }
  return `${out.join('\n').trimEnd()}\n`;
}

function build(): { constructors: string; richText: string } {
  const author = read(AUTHOR);
  const inputs = parseDeclarations(author);
  for (const [name, declaration] of inputs) {
    const unread = declaration.kind === 'interface' ? declaration.unread[0] : undefined;
    if (unread !== undefined) {
      throw new Error(`cannot read the line ${JSON.stringify(unread)} in ${name}; write each field as \`readonly name: Type;\` on one line`);
    }
  }
  const declarations = new Map([...parseDeclarations(read(MODEL)), ...inputs]);
  const docs = functionDocs(author);

  const found = constructorNames(author).sort();
  const expected = [...CONSTRUCTOR_ORDER].sort();
  if (JSON.stringify(found) !== JSON.stringify(expected)) {
    throw new Error(
      `constructor drift: src/author.ts exports ${found.join(', ')}, the reference lists ${expected.join(', ')}`,
    );
  }

  return {
    constructors: renderConstructors(docs, declarations),
    richText: renderRichText(docs),
  };
}

function firstDifference(actual: string, expected: string): string {
  const a = actual.split('\n');
  const b = expected.split('\n');
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if (a[index] === b[index]) continue;
    return `line ${String(index + 1)}\n  file:      ${JSON.stringify(a[index] ?? '<end>')}\n  generated: ${JSON.stringify(b[index] ?? '<end>')}`;
  }
  return 'bytes differ';
}

function check(): void {
  const { constructors, richText } = build();
  const targets: [string, string][] = [
    [CONSTRUCTORS, constructors],
    [RICH_TEXT, richText],
  ];
  const problems: string[] = [];
  for (const [path, expected] of targets) {
    if (!existsSync(path)) {
      problems.push(`${path} is missing; run bun run skill:build`);
      continue;
    }
    const actual = read(path);
    if (actual !== expected) {
      problems.push(`${path} is stale; run bun run skill:build\n${firstDifference(actual, expected)}`);
    }
  }

  if (!existsSync(SKILL)) {
    problems.push(`${SKILL} is missing`);
  } else {
    const skill = read(SKILL);
    for (const needle of ['name: draw-llm-architecture', 'llm-arch-diagram/2']) {
      if (!skill.includes(needle)) problems.push(`${SKILL} does not mention ${JSON.stringify(needle)}`);
    }
  }

  for (const path of [SKILL, CONSTRUCTORS, RICH_TEXT]) {
    if (!existsSync(path)) continue;
    for (const match of read(path).matchAll(/\]\(([^)#]+)(#[^)]*)?\)/g)) {
      const target = match[1] ?? '';
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('/')) continue;
      const resolved = join(dirname(path), target);
      if (!existsSync(resolved)) {
        problems.push(`${path} links to missing ${JSON.stringify(target)} (resolved ${resolved})`);
      }
    }
  }

  if (problems.length > 0) {
    for (const problem of problems) console.error(`skill:check: ${problem}`);
    process.exit(1);
  }
  console.log(`skill:check: ok (${CONSTRUCTOR_ORDER.length} constructors, 2 references)`);
}

function write(): void {
  const { constructors, richText } = build();
  mkdirSync(dirname(CONSTRUCTORS), { recursive: true });
  writeFileSync(CONSTRUCTORS, constructors);
  writeFileSync(RICH_TEXT, richText);
  console.log(`wrote ${CONSTRUCTORS}`);
  console.log(`wrote ${RICH_TEXT}`);
}

if (process.argv.includes('--write')) write();
else check();
