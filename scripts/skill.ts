import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_METRICS } from '../src/metrics.ts';
import { DEFAULT_TOKENS } from '../src/theme.ts';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const AUTHOR = join(ROOT, 'src', 'author.ts');
const MODEL = join(ROOT, 'src', 'model.ts');
const SKILL_DIR = join(ROOT, 'skills', 'draw-llm-architecture');
const CONSTRUCTORS = join(SKILL_DIR, 'references', 'constructors.md');
const RICH_TEXT = join(SKILL_DIR, 'references', 'rich-text.md');
const STYLE = join(SKILL_DIR, 'references', 'style.md');
const MEASUREMENTS = join(ROOT, 'scripts', 'style-measurements.json');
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

const STYLE_ORDER = [
  'title',
  'emphasis',
  'nodes',
  'notes',
  'panels',
  'badges',
  'leaders',
  'accent',
  'rhythm',
] as const;

const SOURCE_TAGS = ['[measured html]', '[measured image]', '[package]'] as const;

interface StyleSection {
  readonly name: string;
  readonly heading: string;
  readonly doc: string;
}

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

function styleSections(source: string): StyleSection[] {
  const start = source.indexOf('export const STYLE_GUIDANCE');
  if (start < 0) throw new Error('src/author.ts has no exported STYLE_GUIDANCE const');
  const open = source.indexOf('{', start);
  const close = matchingBrace(source, open);
  const body = source.slice(open + 1, close);
  const sections: StyleSection[] = [];
  let offset = 0;
  for (const line of body.split('\n')) {
    const match = /^(\w+): '([^']*)',$/.exec(line.trim());
    if (match !== null) {
      const name = match[1] ?? '';
      const heading = match[2] ?? '';
      if (/\d/.test(heading)) throw new Error(`STYLE_GUIDANCE.${name} heading contains a digit`);
      const doc = docBefore(body, offset);
      if (doc === '') throw new Error(`STYLE_GUIDANCE.${name} needs a JSDoc block`);
      const summary = readDoc(doc).summary;
      if (/\d/.test(summary.replace(/\{\{[^}]*\}\}/g, ''))) {
        throw new Error(
          `STYLE_GUIDANCE.${name} contains a literal digit; every number must come from a {{...}} placeholder`,
        );
      }
      sections.push({ name, heading, doc: summary });
    }
    offset += line.length + 1;
  }
  return sections;
}

function flattenNumbers(value: unknown, prefix: string, out: Map<string, number>): void {
  if (typeof value === 'number') {
    out.set(prefix, value);
    return;
  }
  if (value === null || typeof value !== 'object') return;
  for (const [key, entry] of Object.entries(value)) {
    flattenNumbers(entry, prefix === '' ? key : `${prefix}.${key}`, out);
  }
}

function measureValue(measurements: unknown, path: string): number | undefined {
  let current: unknown = measurements;
  for (const part of path.split('.')) {
    if (part === 'length' && Array.isArray(current)) {
      current = current.length;
      continue;
    }
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === 'number' ? current : undefined;
}

interface StyleSources {
  readonly measurements: unknown;
  readonly packageValues: ReadonlyMap<string, number>;
  readonly allowed: ReadonlySet<number>;
}

function styleSources(): StyleSources {
  if (!existsSync(MEASUREMENTS)) {
    throw new Error(`${MEASUREMENTS} is missing; run bun run style:measure against the corpus`);
  }
  const measurements: unknown = JSON.parse(read(MEASUREMENTS));
  const packageValues = new Map<string, number>();
  flattenNumbers(DEFAULT_METRICS, 'metrics', packageValues);
  flattenNumbers(DEFAULT_TOKENS, 'tokens', packageValues);
  const allowed = new Set<number>(packageValues.values());
  const measured = new Map<string, number>();
  flattenNumbers(measurements, '', measured);
  for (const value of measured.values()) allowed.add(value);
  return { measurements, packageValues, allowed };
}

function resolveStyle(text: string, sources: StyleSources): string {
  return text.replace(/\{\{([a-z]+)\.([\w.]+)\}\}/g, (token, scope: string, path: string) => {
    if (scope === 'package') {
      const value = sources.packageValues.get(path);
      if (value === undefined) {
        throw new Error(`STYLE_GUIDANCE uses ${token}, which names no value in DEFAULT_METRICS or DEFAULT_TOKENS`);
      }
      return String(value);
    }
    if (scope === 'html' || scope === 'image' || scope === 'corpus') {
      const value = measureValue(sources.measurements, `${scope}.${path}`);
      if (value === undefined) {
        throw new Error(`STYLE_GUIDANCE uses ${token}, which names no value in scripts/style-measurements.json`);
      }
      return String(value);
    }
    throw new Error(`STYLE_GUIDANCE uses ${token} with an unknown source ${scope}`);
  });
}

function styleProblems(text: string, allowed: ReadonlySet<number>): string[] {
  const problems: string[] = [];
  const numbers = [...text.matchAll(/\d+/g)];
  for (const [index, match] of numbers.entries()) {
    const value = Number(match[0]);
    if (!allowed.has(value)) {
      problems.push(`${match[0]} at line ${String(lineOf(text, match.index ?? 0))} is in no source`);
    }
    const start = (match.index ?? 0) + match[0].length;
    const end = index + 1 < numbers.length ? numbers[index + 1]?.index ?? text.length : text.length;
    const window = text.slice(start, end);
    if (!SOURCE_TAGS.some((tag) => window.includes(tag))) {
      problems.push(`${match[0]} at line ${String(lineOf(text, match.index ?? 0))} has no source tag after it`);
    }
  }
  for (const tag of SOURCE_TAGS) {
    if (!text.includes(tag)) problems.push(`style.md never mentions ${tag}`);
  }
  return problems;
}

function lineOf(text: string, offset: number): number {
  return text.slice(0, offset).split('\n').length;
}

function renderStyle(sources: StyleSources): string {
  const sections = styleSections(read(AUTHOR));
  const found = sections.map((section) => section.name).sort();
  const expected = [...STYLE_ORDER].sort();
  if (JSON.stringify(found) !== JSON.stringify(expected)) {
    throw new Error(
      `style guidance drift: src/author.ts lists ${found.join(', ')}, the reference lists ${expected.join(', ')}`,
    );
  }
  const byName = new Map(sections.map((section) => [section.name, section]));
  const out: string[] = [];
  out.push('# Style reference');
  out.push('');
  out.push(
    'The visual language of the reference diagrams, as an author needs it. Every number carries its source: [measured html] from the reference pages, [measured image] from the corpus images, or [package] from the measured default tables. `bun run style:measure` rewrites the measurement table and `bun run style:check` refuses a number that is in none of those sources.',
  );
  for (const name of STYLE_ORDER) {
    const section = byName.get(name);
    if (section === undefined) throw new Error(`style guidance has no ${name}`);
    out.push('');
    out.push(`## ${section.heading}`);
    out.push('');
    out.push(resolveStyle(section.doc, sources));
  }
  return `${out.join('\n').trimEnd()}\n`;
}

function build(): { constructors: string; richText: string; style: string; sources: StyleSources } {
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

  const sources = styleSources();
  return {
    constructors: renderConstructors(docs, declarations),
    richText: renderRichText(docs),
    style: renderStyle(sources),
    sources,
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

function check(only: 'all' | 'style' = 'all'): void {
  const { constructors, richText, style, sources } = build();
  const targets: [string, string][] = [
    [CONSTRUCTORS, constructors],
    [RICH_TEXT, richText],
    [STYLE, style],
  ];
  const problems: string[] = [];
  for (const [path, expected] of targets) {
    if (only === 'style' && path !== STYLE) continue;
    if (!existsSync(path)) {
      problems.push(`${path} is missing; run bun run skill:build`);
      continue;
    }
    const actual = read(path);
    if (actual !== expected) {
      problems.push(`${path} is stale; run bun run skill:build\n${firstDifference(actual, expected)}`);
    }
  }

  if (only === 'all' && !existsSync(SKILL)) {
    problems.push(`${SKILL} is missing`);
  } else if (only === 'all') {
    const skill = read(SKILL);
    for (const needle of ['name: draw-llm-architecture', 'llm-arch-diagram/2']) {
      if (!skill.includes(needle)) problems.push(`${SKILL} does not mention ${JSON.stringify(needle)}`);
    }
  }

  const links = only === 'style' ? [STYLE] : [SKILL, CONSTRUCTORS, RICH_TEXT, STYLE];
  for (const path of links) {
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

  if (existsSync(STYLE)) {
    for (const problem of styleProblems(read(STYLE), sources.allowed)) problems.push(`style.md: ${problem}`);
  }

  if (problems.length > 0) {
    for (const problem of problems) console.error(`skill:check: ${problem}`);
    process.exit(1);
  }
  console.log(
    only === 'style'
      ? `skill:check: ok (style.md, ${String(SOURCE_TAGS.length)} source tags)`
      : `skill:check: ok (${CONSTRUCTOR_ORDER.length} constructors, 3 references)`,
  );
}

function write(): void {
  const { constructors, richText, style } = build();
  mkdirSync(dirname(CONSTRUCTORS), { recursive: true });
  writeFileSync(CONSTRUCTORS, constructors);
  writeFileSync(RICH_TEXT, richText);
  writeFileSync(STYLE, style);
  console.log(`wrote ${CONSTRUCTORS}`);
  console.log(`wrote ${RICH_TEXT}`);
  console.log(`wrote ${STYLE}`);
}

if (process.argv.includes('--write')) write();
else check(process.argv.includes('--check-style') ? 'style' : 'all');
