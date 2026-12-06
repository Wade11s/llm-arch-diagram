import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { corpusRoot } from './corpus.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const SCHEMA = 'llm-arch-diagram.corpus-census/1';
const DEFAULT_OUTPUT = join(PACKAGE, 'docs', 'corpus', 'census.json');
const DEFAULT_ELEMENTS = join(PACKAGE, '.pstack', 'corpus-census', 'elements.json');
const REQUESTED_STYLE = {
  border: 4,
  radii: [26, 22],
  fontSizes: [110, 42, 36, 30],
  colors: ['#f27200', '#5e5e5e', '#d5d5d5'],
  plus: 52,
  multiply: 36,
} as const;

type JsonObject = Record<string, unknown>;

interface HtmlText {
  readonly kind: 'text';
  readonly text: string;
}

interface HtmlElement {
  readonly kind: 'element';
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: readonly HtmlChild[];
  readonly parent?: HtmlElement;
  readonly order: number;
}

type HtmlChild = HtmlText | HtmlElement;

interface Style {
  readonly [key: string]: string | undefined;
}

interface Shape {
  readonly node: HtmlElement;
  readonly tag: string;
  readonly classes: readonly string[];
  readonly text: string;
  readonly style: Style;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly border: number;
  readonly fill?: string;
  readonly stroke?: string;
  readonly ink?: string;
  readonly fontSize?: number;
  readonly weight?: number;
}

interface RepeatFeature {
  readonly present: boolean;
  readonly counts: readonly number[];
  readonly labels: readonly string[];
  readonly bracePaths: number;
}

interface OperatorFeature {
  readonly total: number;
  readonly residual: number;
  readonly moe: number;
  readonly other: number;
  readonly widths: readonly number[];
  readonly heights: readonly number[];
}

interface MoeFeature {
  readonly present: boolean;
  readonly badges: readonly string[];
  readonly shared: number | null;
  readonly routed: number | null;
  readonly expertBoxes: number;
}

interface BranchFeature {
  readonly parallelRows: number;
  readonly widestRow: number;
  readonly fanOutSources: number;
  readonly skipWires: number;
}

interface PaintFeature {
  readonly boxFills: readonly string[];
  readonly colourfulFills: number;
  readonly distinctFills: number;
}

interface CensusRow {
  readonly slug: string;
  readonly referenceHtml: string;
  readonly image: string;
  readonly title: string;
  readonly canvas: { readonly width: number; readonly height: number };
  readonly features: {
    readonly domDepth: number;
    readonly panelDepth: number;
    readonly repeat: RepeatFeature;
    readonly residuals: number;
    readonly sideInputs: readonly string[];
    readonly detailBodies: readonly string[];
    readonly moe: MoeFeature;
    readonly noteLanes: readonly string[];
    readonly crossRowConnections: number;
    readonly branch: BranchFeature;
    readonly paint: PaintFeature;
    readonly detailTitles: readonly string[];
    readonly plus: OperatorFeature;
    readonly multiply: OperatorFeature;
  };
  readonly style: {
    readonly borderWidths: readonly number[];
    readonly radii: readonly number[];
    readonly fontSizes: readonly number[];
    readonly colors: readonly string[];
    readonly requested: {
      readonly border: number;
      readonly radius26: number;
      readonly radius22: number;
      readonly font110: number;
      readonly font42: number;
      readonly font36: number;
      readonly font30: number;
      readonly colorF27200: number;
      readonly color5E5E5E: number;
      readonly colorD5D5D5: number;
      readonly plus52: number;
      readonly multiply36: number;
    };
  };
  readonly featureKeys: readonly string[];
}

interface Census {
  readonly schema: string;
  readonly corpus: string;
  readonly count: number;
  readonly rows: readonly CensusRow[];
  readonly summary: {
    readonly featureCounts: Readonly<Record<string, number>>;
    readonly styleCounts: Readonly<Record<string, number>>;
  };
  readonly representatives: readonly string[];
  readonly holdout: readonly string[];
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  times: '×',
  bull: '•',
  middot: '·',
  rarr: '→',
  nbsp: ' ',
};

function decode(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z]+);/g, (match, entity: string) => {
    if (entity.startsWith('#x')) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    if (entity.startsWith('#')) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    return ENTITIES[entity] ?? match;
  });
}

function parseAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of source.matchAll(/([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const name = match[1];
    const value = match[2] ?? match[3];
    if (name !== undefined && value !== undefined) attrs[name.toLowerCase()] = decode(value);
  }
  return attrs;
}

function parseHtml(source: string): HtmlElement {
  const root: HtmlElement = { kind: 'element', tag: '#document', attrs: {}, children: [], order: -1 };
  const stack: HtmlElement[] = [root];
  let order = 0;
  let cursor = 0;
  const append = (child: HtmlChild): void => {
    const parent = stack[stack.length - 1];
    if (parent === undefined) return;
    (parent.children as HtmlChild[]).push(child);
  };
  const tokens = /<!--[\s\S]*?-->|<(\/?)([A-Za-z][-A-Za-z0-9:_]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  for (const match of source.matchAll(tokens)) {
    const before = source.slice(cursor, match.index);
    if (before !== '') append({ kind: 'text', text: decode(before) });
    cursor = match.index + match[0].length;
    const closing = match[1] === '/';
    const rawTag = match[2];
    if (rawTag === undefined) continue;
    const tag = rawTag.toLowerCase();
    if (closing) {
      for (let index = stack.length - 1; index > 0; index -= 1) {
        if (stack[index]?.tag === tag) {
          stack.length = index;
          break;
        }
      }
      continue;
    }
    const element: HtmlElement = {
      kind: 'element',
      tag,
      attrs: parseAttrs(match[3] ?? ''),
      children: [],
      parent: stack[stack.length - 1],
      order,
    };
    order += 1;
    append(element);
    if (match[4] !== '/' && !VOID_TAGS.has(tag)) stack.push(element);
  }
  const tail = source.slice(cursor);
  if (tail !== '') append({ kind: 'text', text: decode(tail) });
  return root;
}

function elements(root: HtmlElement): HtmlElement[] {
  const found: HtmlElement[] = [];
  const visit = (node: HtmlElement): void => {
    for (const child of node.children) {
      if (child.kind !== 'element') continue;
      found.push(child);
      visit(child);
    }
  };
  visit(root);
  return found;
}

function textOf(node: HtmlElement): string {
  let text = '';
  for (const child of node.children) text += child.kind === 'text' ? child.text : textOf(child);
  return text;
}

function compact(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function classesOf(node: HtmlElement): string[] {
  return (node.attrs.class ?? '').split(/\s+/).filter((name) => name !== '');
}

function parseProperties(source: string): Style {
  const style: Record<string, string> = {};
  for (const declaration of source.split(';')) {
    const index = declaration.indexOf(':');
    if (index < 0) continue;
    const name = declaration.slice(0, index).trim().toLowerCase();
    const value = declaration.slice(index + 1).trim();
    if (name !== '' && value !== '') style[name] = value;
  }
  return style;
}

function cssRules(source: string): { readonly classes: ReadonlyMap<string, Style>; readonly ids: ReadonlyMap<string, Style> } {
  const classes = new Map<string, Style>();
  const ids = new Map<string, Style>();
  for (const sheet of source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) {
    for (const rule of (sheet[1] ?? '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const style = parseProperties(rule[2] ?? '');
      for (const selector of (rule[1] ?? '').split(',')) {
        const found = /^\s*([.#])([-A-Za-z_][-A-Za-z0-9_]*)\s*$/.exec(selector);
        if (found === null) continue;
        const table = found[1] === '.' ? classes : ids;
        const key = found[2];
        if (key !== undefined) table.set(key, { ...(table.get(key) ?? {}), ...style });
      }
    }
  }
  return { classes, ids };
}

function styleOf(node: HtmlElement, rules: ReturnType<typeof cssRules>): Style {
  const style: Record<string, string> = {};
  for (const name of classesOf(node)) Object.assign(style, rules.classes.get(name) ?? {});
  if (node.attrs.id !== undefined) Object.assign(style, rules.ids.get(node.attrs.id) ?? {});
  Object.assign(style, parseProperties(node.attrs.style ?? ''));
  return style;
}

function px(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(value.trim());
  if (match === null) return undefined;
  const number = Number(match[1]);
  return Number.isFinite(number) ? number : undefined;
}

function numberAttr(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const match = /^(-?\d+(?:\.\d+)?)(?:px)?$/.exec(value.trim());
  if (match === null) return undefined;
  const number = Number(match[1]);
  return Number.isFinite(number) ? number : undefined;
}

function colour(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const match = /#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/.exec(value);
  if (match === null) return undefined;
  const digits = match[1] ?? '';
  const full = digits.length === 3 ? digits.split('').map((digit) => `${digit}${digit}`).join('') : digits;
  return `#${full.toLowerCase()}`;
}

function radiusOf(value: string | undefined, height: number): number {
  if (value === undefined) return 0;
  const match = /(-?\d+(?:\.\d+)?)(px|%)?/.exec(value);
  if (match === null) return 0;
  const number = Number(match[1]);
  if (!Number.isFinite(number)) return 0;
  return match[2] === '%' ? Math.abs(number * height / 100) : Math.abs(number);
}

function borderOf(value: string | undefined): number {
  if (value === undefined) return 0;
  const match = /(\d+(?:\.\d+)?)px/.exec(value);
  if (match === null) return 0;
  const number = Number(match[1]);
  return Number.isFinite(number) ? number : 0;
}

function maxDepth(root: HtmlElement): number {
  const visit = (node: HtmlElement, depth: number): number => {
    let deepest = depth;
    for (const child of node.children) {
      if (child.kind === 'element') deepest = Math.max(deepest, visit(child, depth + 1));
    }
    return deepest;
  };
  return visit(root, 0);
}

function pathNumbers(path: string): number[] {
  return [...path.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0])).filter(Number.isFinite);
}

function pathBounds(path: string): { x: number; y: number; width: number; height: number } | undefined {
  const numbers = pathNumbers(path);
  if (numbers.length < 4) return undefined;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let index = 0; index + 1 < numbers.length; index += 2) {
    const x = numbers[index];
    const y = numbers[index + 1];
    if (x !== undefined && y !== undefined) {
      xs.push(x);
      ys.push(y);
    }
  }
  if (xs.length === 0 || ys.length === 0) return undefined;
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const right = Math.max(...xs);
  const bottom = Math.max(...ys);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function isInsideMarker(node: HtmlElement): boolean {
  let current: HtmlElement | undefined = node;
  while (current !== undefined) {
    if (current.tag === 'marker' || current.tag === 'defs') return true;
    current = current.parent;
  }
  return false;
}

function mode(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].sort((first, second) => second[1] - first[1] || first[0] - second[0])[0]?.[0] ?? null;
}

function countValue(values: readonly number[], target: number): number {
  return values.filter((value) => Math.abs(value - target) < 0.01).length;
}

function countColour(values: readonly string[], target: string): number {
  return values.filter((value) => value === target).length;
}

function uniqueSorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort((first, second) => first.localeCompare(second));
}

function panelDepth(panels: readonly Shape[]): number {
  const sorted = [...panels].sort((first, second) => second.width * second.height - first.width * first.height);
  const depths = new Map<Shape, number>();
  const contains = (outer: Shape, inner: Shape): boolean =>
    inner.x >= outer.x - 1 && inner.y >= outer.y - 1 &&
    inner.x + inner.width <= outer.x + outer.width + 1 &&
    inner.y + inner.height <= outer.y + outer.height + 1;
  for (const panel of sorted) {
    let depth = 1;
    for (const outer of sorted) {
      if (outer === panel || !contains(outer, panel)) continue;
      depth = Math.max(depth, (depths.get(outer) ?? 1) + 1);
    }
    depths.set(panel, depth);
  }
  return Math.max(0, ...depths.values());
}

function mainAxis(boxes: readonly Shape[], canvasWidth: number): number {
  const bins = new Map<number, Shape[]>();
  for (const box of boxes) {
    if (box.x + box.width / 2 > canvasWidth * 0.62) continue;
    const bin = Math.floor((box.x + box.width / 2) / 80);
    const rows = bins.get(bin) ?? [];
    rows.push(box);
    bins.set(bin, rows);
  }
  const rows = [...bins.values()].sort((first, second) => second.length - first.length)[0] ?? [];
  if (rows.length === 0) return canvasWidth * 0.38;
  return rows.reduce((sum, box) => sum + box.x + box.width / 2, 0) / rows.length;
}

function numberFromText(value: string): number | null {
  const match = /(\d[\d,]*)/.exec(value);
  if (match === null) return null;
  const number = Number((match[1] ?? '').replaceAll(',', ''));
  return Number.isFinite(number) ? number : null;
}

function classifyDetailBodies(rightText: string, allText: string): string[] {
  const text = rightText === '' ? allText : rightText;
  const found: string[] = [];
  if (/MoE|mixture[- ]of[- ]experts/i.test(text) && /router|expert/i.test(text)) found.push('moe');
  if (/SwiGLU|SiLU/i.test(text) && /linear layer/i.test(text)) found.push('swiglu');
  if (/Mamba/i.test(text)) found.push('mamba');
  if (/linear attention|DeltaNet|Gated DeltaNet/i.test(text)) found.push('linear-attention');
  if (/conv(?:olution)?/i.test(text) && /kernel|scan|detail|mixer/i.test(text)) found.push('conv');
  if (/GQA|grouped[- ]query|multi[- ]head|QK[- ]Norm/i.test(text) && /heads|RoPE|NoPE|attention/i.test(text)) found.push('attention');
  return uniqueSorted(found);
}

function featureKeys(row: Omit<CensusRow, 'featureKeys'>): string[] {
  const keys = new Set<string>();
  keys.add(`panel-depth:${row.features.panelDepth}`);
  keys.add(`dom-depth:${row.features.domDepth}`);
  if (row.features.repeat.present) {
    keys.add('repeat');
    for (const count of row.features.repeat.counts) {
      keys.add(count < 10 ? 'repeat.count:lt10' : count < 50 ? 'repeat.count:10-49' : count < 100 ? 'repeat.count:50-99' : 'repeat.count:100+');
    }
  } else keys.add('no-repeat');
  keys.add(`residuals:${row.features.residuals}`);
  if (row.features.sideInputs.length > 0) keys.add('side-input');
  for (const body of row.features.detailBodies) keys.add(`detail:${body}`);
  if (row.features.detailBodies.length === 0) keys.add('detail:none');
  if (row.features.moe.present) {
    keys.add('moe');
    keys.add(`moe.shared:${row.features.moe.shared ?? 'unknown'}`);
    keys.add(`moe.routed:${row.features.moe.routed ?? 'unknown'}`);
  }
  for (const lane of row.features.noteLanes) keys.add(`note-lane:${lane}`);
  if (row.features.crossRowConnections > 0) keys.add('cross-row');
  if (row.features.branch.parallelRows > 0) keys.add('parallel-row');
  if (row.features.branch.fanOutSources > 0) keys.add('fan-out');
  if (row.features.branch.skipWires > row.features.residuals + 1) keys.add('skip-wire');
  if (row.features.paint.colourfulFills > 0) keys.add('colourful-fill');
  if (row.features.plus.residual > 0) keys.add('plus:residual');
  if (row.features.plus.moe > 0) keys.add('plus:moe');
  if (row.features.multiply.total > 0) keys.add('multiply:swiglu');
  return [...keys].sort();
}

interface ElementRow {
  readonly tag: string;
  readonly text: string;
  readonly classes: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly border: number;
  readonly fill?: string;
  readonly stroke?: string;
  readonly ink?: string;
  readonly fontSize?: number;
  readonly weight?: number;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function elementRows(shapes: readonly Shape[]): ElementRow[] {
  return shapes.map((shape) => ({
    tag: shape.tag,
    text: shape.text,
    classes: shape.classes,
    x: round(shape.x),
    y: round(shape.y),
    width: round(shape.width),
    height: round(shape.height),
    radius: round(shape.radius),
    border: round(shape.border),
    ...(shape.fill === undefined ? {} : { fill: shape.fill }),
    ...(shape.stroke === undefined ? {} : { stroke: shape.stroke }),
    ...(shape.ink === undefined ? {} : { ink: shape.ink }),
    ...(shape.fontSize === undefined ? {} : { fontSize: round(shape.fontSize) }),
    ...(shape.weight === undefined ? {} : { weight: shape.weight }),
  })).sort((first, second) => first.y - second.y || first.x - second.x || first.text.localeCompare(second.text));
}

function measureSlug(corpus: string, slug: string): { readonly row: CensusRow; readonly elements: readonly ElementRow[] } {
  const reproduction = join(corpus, 'reproduction', slug);
  const htmlName = readdirSync(reproduction).find((name) => /^workbuddy__.*\.html$/.test(name));
  if (htmlName === undefined) throw new Error(`${slug}: no workbuddy HTML`);
  const referenceHtml = join('reproduction', slug, htmlName);
  const source = readFileSync(join(corpus, referenceHtml), 'utf8');
  const tree = parseHtml(source);
  const all = elements(tree);
  const rules = cssRules(source);
  const meta = all.find((node) => node.tag === 'meta' && node.attrs.name === 'repro-canvas');
  const canvasMatch = /(\d+)x(\d+)/.exec(meta?.attrs.content ?? '');
  if (canvasMatch === null) throw new Error(`${slug}: missing repro-canvas`);
  const width = Number(canvasMatch[1]);
  const height = Number(canvasMatch[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`${slug}: invalid repro-canvas`);
  }
  const titleNode = all.find((node) => node.tag === 'title');
  const title = compact(textOf(titleNode ?? tree));

  const shapes: Shape[] = [];
  for (const node of all) {
    if (node.tag !== 'div' && node.tag !== 'span' && node.tag !== 'rect' && node.tag !== 'text') continue;
    const style = node.tag === 'rect' || node.tag === 'text' ? {} : styleOf(node, rules);
    const x = node.tag === 'rect' || node.tag === 'text' ? numberAttr(node.attrs.x) : px(style.left);
    const y = node.tag === 'rect' || node.tag === 'text' ? numberAttr(node.attrs.y) : px(style.top);
    const shapeWidth = node.tag === 'rect' || node.tag === 'text' ? numberAttr(node.attrs.width) : px(style.width);
    const shapeHeight = node.tag === 'rect' || node.tag === 'text' ? numberAttr(node.attrs.height) : px(style.height);
    if (x === undefined || y === undefined) continue;
    const text = compact(textOf(node));
    const fontSize = px(style['font-size']) ?? numberAttr(node.attrs['font-size']);
    const textWidth = Math.max(20, text.length * (fontSize ?? 30) * 0.55);
    const lineCount = node.tag === 'text' ? 1 : 1 + elements(node).filter((child) => child.tag === 'br').length;
    const textHeight = (fontSize ?? 30) * 1.2 * lineCount;
    const inferredWidth = shapeWidth ?? (text === '' ? 0 : textWidth);
    const inferredHeight = shapeHeight ?? (text === '' ? 0 : textHeight);
    if (inferredWidth <= 0 || inferredHeight <= 0) continue;
    const radius = node.tag === 'rect'
      ? numberAttr(node.attrs.rx) ?? 0
      : radiusOf(style['border-radius'], inferredHeight);
    const border = node.tag === 'rect'
      ? borderOf(node.attrs['stroke-width'])
      : borderOf(style.border ?? style['border-width']);
    const fill = node.tag === 'rect' ? colour(node.attrs.fill) : colour(style.background ?? style['background-color']);
    const stroke = node.tag === 'rect' ? colour(node.attrs.stroke) : colour(style.border ?? style['border-color']);
    const ink = node.tag === 'rect' ? undefined : colour(style.color);
    const weightValue = style['font-weight'] ?? node.attrs['font-weight'];
    const weight = weightValue === undefined ? undefined : Number(weightValue);
    shapes.push({
      node,
      tag: node.tag,
      classes: classesOf(node),
      text,
      style,
      x,
      y,
      width: inferredWidth,
      height: inferredHeight,
      radius,
      border,
      ...(fill === undefined ? {} : { fill }),
      ...(stroke === undefined ? {} : { stroke }),
      ...(ink === undefined ? {} : { ink }),
      ...(fontSize === undefined ? {} : { fontSize }),
      ...(weight === undefined || !Number.isFinite(weight) ? {} : { weight }),
    });
  }

  const isPlus = (shape: Shape): boolean => shape.text === '+' || shape.text === '＋';
  const isMultiply = (shape: Shape): boolean => shape.text === '×' || shape.text === 'x' || shape.text === 'X';
  const isBadge = (shape: Shape): boolean =>
    shape.classes.some((name) => /badge/i.test(name)) ||
    (shape.width <= 90 && shape.height <= 90 && shape.text !== '' && /^[\d.,]+[kKmM]?$/.test(shape.text) && (shape.weight ?? 0) >= 600);
  const isTitle = (shape: Shape): boolean =>
    shape.text !== '' &&
    (shape.text === title || shape.classes.some((name) => /^(title|page-title)$/i.test(name))) &&
    !isPlus(shape) && !isMultiply(shape);
  const panels = shapes.filter((shape) =>
    shape.text === '' && shape.width >= 200 && shape.height >= 140 &&
    !shape.classes.some((name) => /box|node|badge/i.test(name)),
  );
  const boxes = shapes.filter((shape) =>
    shape.text !== '' && !isTitle(shape) && !isPlus(shape) && !isMultiply(shape) && !isBadge(shape) &&
    (shape.classes.some((name) => /^(box|node|cell|boxText|smallBox|smallBoxText|darkbox|graybox|expert|pill)$/i.test(name)) || shape.border > 0),
  );
  const axis = mainAxis(boxes, width);
  const mainBoxes = boxes.filter((box) => Math.abs(box.x + box.width / 2 - axis) <= 170);
  const attention = mainBoxes.find((box) => /attention/i.test(box.text));
  const sideInputs = boxes
    .filter((box) => {
      if (mainBoxes.includes(box)) return false;
      if (attention !== undefined) {
        const vertical = box.y < attention.y + attention.height && box.y + box.height > attention.y;
        const gap = attention.x - (box.x + box.width);
        return vertical && gap >= -20 && gap <= 260;
      }
      return box.x + box.width < axis - 100 && /RoPE|NoPE|Conv|side/i.test(box.text);
    })
    .map((box) => box.text);

  const repeatLabels = shapes
    .map((shape) => shape.text)
    .filter((text) => /^\d[\d,]*\s*[×x]$/i.test(text) || /^[×x]\s*\d[\d,]*$/i.test(text));
  const repeatCounts = repeatLabels.map((label) => numberFromText(label)).filter((value): value is number => value !== null);
  const bracePaths = all.filter((node) => {
    if (node.tag !== 'path' || isInsideMarker(node)) return false;
    const id = node.attrs.id ?? '';
    const cls = node.attrs.class ?? '';
    if (/brace|repeat/i.test(`${id} ${cls}`)) return true;
    const path = node.attrs.d ?? '';
    const bounds = pathBounds(path);
    return bounds !== undefined && bounds.width <= 140 && bounds.height <= 220 &&
      (path.match(/[Cc]/g) ?? []).length >= 2 && /[Cc]/.test(path);
  }).length;
  const repeat: RepeatFeature = {
    present: repeatCounts.length > 0 || bracePaths > 0,
    counts: [...new Set(repeatCounts)].sort((first, second) => first - second),
    labels: uniqueSorted(repeatLabels),
    bracePaths,
  };

  const plusShapes = shapes.filter(isPlus);
  const multiplyShapes = shapes.filter(isMultiply);
  const operatorFeature = (operators: readonly Shape[], kind: 'plus' | 'multiply'): OperatorFeature => {
    let residual = 0;
    let moe = 0;
    for (const operator of operators) {
      const centre = operator.x + operator.width / 2;
      if (kind === 'plus' && Math.abs(centre - axis) <= 260) residual += 1;
      else if (centre > width * 0.5) moe += 1;
    }
    return {
      total: operators.length,
      residual,
      moe,
      other: operators.length - residual - moe,
      widths: operators.map((operator) => operator.width),
      heights: operators.map((operator) => operator.height),
    };
  };
  const plus = operatorFeature(plusShapes, 'plus');
  const multiply = operatorFeature(multiplyShapes, 'multiply');

  const rightText = shapes
    .filter((shape) => shape.x > width * 0.5 && shape.text !== '')
    .map((shape) => shape.text)
    .join(' ');
  const allText = shapes.map((shape) => shape.text).join(' ');
  const detailBodies = classifyDetailBodies(rightText, allText);
  const badges = shapes.filter((shape) => isBadge(shape) && shape.x > width * 0.5).map((shape) => shape.text);
  const moePresent = /MoE|mixture[- ]of[- ]experts/i.test(rightText) && /router|expert/i.test(rightText);
  const sharedMatch = /(\d[\d,]*)\s*(?:shared)?/i.exec(rightText.match(/(\d[\d,]*)\s+shared/i)?.[0] ?? '');
  const routedMatch = /(\d[\d,]*)\s*(?:routed\s+)?experts?/i.exec(rightText);
  const shared = badges[0] === undefined
    ? (sharedMatch === null ? null : Number((sharedMatch[1] ?? '').replaceAll(',', '')))
    : numberFromText(badges[0]);
  const routed = badges.length > 1
    ? numberFromText(badges.at(-1) ?? '')
    : (routedMatch === null ? null : Number((routedMatch[1] ?? '').replaceAll(',', '')));
  const expertBoxes = boxes.filter((box) => box.x > width * 0.5 && /expert|feed forward/i.test(box.text)).length;
  const moe: MoeFeature = {
    present: moePresent,
    badges,
    shared: shared !== null && Number.isFinite(shared) ? shared : null,
    routed: routed !== null && Number.isFinite(routed) ? routed : null,
    expertBoxes,
  };

  const noteCandidates = shapes.filter((shape) =>
    shape.text !== '' && !boxes.includes(shape) && !isTitle(shape) && !isPlus(shape) && !isMultiply(shape) && !isBadge(shape) &&
    !/^sample input text$/i.test(shape.text),
  );
  const panelTop = panels.length === 0 ? height * 0.1 : Math.min(...panels.map((panel) => panel.y));
  const panelBottom = panels.length === 0 ? height * 0.9 : Math.max(...panels.map((panel) => panel.y + panel.height));
  const panelLeft = panels.length === 0 ? width * 0.1 : Math.min(...panels.map((panel) => panel.x));
  const panelRight = panels.length === 0 ? width * 0.9 : Math.max(...panels.map((panel) => panel.x + panel.width));
  const noteLanes = uniqueSorted(noteCandidates.map((note) => {
    if (note.y + note.height <= panelTop) return 'header';
    if (note.y >= panelBottom) return 'footer';
    if (panels.some((panel) => note.x >= panel.x && note.y >= panel.y && note.x + note.width <= panel.x + panel.width && note.y + note.height <= panel.y + panel.height)) return 'detail';
    if (note.x + note.width <= panelLeft) return 'left';
    if (note.x >= panelRight) return 'right';
    if (note.x + note.width / 2 < axis) return 'left';
    return 'right';
  }));

  const flowPaths = all
    .filter((node) => node.tag === 'path' && !isInsideMarker(node))
    .filter((node) => {
      let current: HtmlElement | undefined = node;
      while (current !== undefined) {
        if ((current.attrs['marker-end'] ?? '') !== '') return true;
        current = current.parent;
      }
      return false;
    });
  const endpoints = flowPaths.map((node) => {
    const numbers = pathNumbers(node.attrs.d ?? '');
    const first = numbers[0] === undefined || numbers[1] === undefined ? undefined : { x: numbers[0], y: numbers[1] };
    const lastX = numbers.at(-2);
    const lastY = numbers.at(-1);
    const last = lastX === undefined || lastY === undefined ? undefined : { x: lastX, y: lastY };
    return { first, last };
  });
  const rowTops = [...new Set(mainBoxes.map((box) => Math.round(box.y)))].sort((first, second) => first - second);
  const pitches = rowTops.slice(1).map((top, index) => top - (rowTops[index] ?? top)).filter((value) => value > 0);
  const pitch = mode(pitches) ?? 100;
  const skipWires = endpoints.filter(({ first, last }) =>
    first !== undefined && last !== undefined && Math.abs(last.y - first.y) > pitch * 1.6 && Math.abs(last.x - first.x) < 240,
  ).length;
  const byStart = new Map<string, Set<string>>();
  for (const { first, last } of endpoints) {
    if (first === undefined || last === undefined) continue;
    const start = `${Math.round(first.x / 6)}:${Math.round(first.y / 6)}`;
    const end = `${Math.round(last.x / 6)}:${Math.round(last.y / 6)}`;
    const targets = byStart.get(start) ?? new Set<string>();
    targets.add(end);
    byStart.set(start, targets);
  }
  const fanOutSources = [...byStart.values()].filter((targets) => targets.size >= 2).length;
  const mainRows = new Map<number, number>();
  for (const box of mainBoxes) {
    const row = Math.round(box.y / 8);
    mainRows.set(row, (mainRows.get(row) ?? 0) + 1);
  }
  const parallelRows = [...mainRows.values()].filter((count) => count >= 2).length;
  const widestRow = Math.max(1, ...mainRows.values());
  const branch: BranchFeature = { parallelRows, widestRow, fanOutSources, skipWires };
  const crossRowConnections = skipWires;
  const boxFills = uniqueSorted(boxes.map((box) => box.fill ?? '#ffffff'));
  const chroma = (hex: string): number => {
    const value = Number.parseInt(hex.slice(1), 16);
    if (!Number.isFinite(value)) return 0;
    const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    return Math.max(...channels) - Math.min(...channels);
  };
  const paint: PaintFeature = {
    boxFills,
    colourfulFills: boxFills.filter((fill) => chroma(fill) > 12).length,
    distinctFills: boxFills.length,
  };
  const detailTitles = uniqueSorted(shapes
    .filter((shape) => shape.x > width * 0.5 && shape.text !== '' && (shape.fontSize ?? 0) >= 30)
    .filter((shape) => !/^(linear layer|silu|silu activation|router|feed forward|rmsnorm|norm|l2 norm|linear|scaled dot-product attention|gated delta rule)$/i.test(shape.text))
    .map((shape) => shape.text.slice(0, 80)));

  const borderWidths = [...source.matchAll(/(?:border(?:-width)?|stroke-width):\s*(\d+(?:\.\d+)?)px/g)]
    .map((match) => Number(match[1]))
    .filter(Number.isFinite);
  const radii = [
    ...[...source.matchAll(/border-radius:\s*(\d+(?:\.\d+)?)px/g)].map((match) => Number(match[1])),
    ...[...source.matchAll(/\brx="(\d+(?:\.\d+)?)"/g)].map((match) => Number(match[1])),
  ].filter(Number.isFinite);
  const fontSizes = [
    ...[...source.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map((match) => Number(match[1])),
    ...[...source.matchAll(/font-size="(\d+(?:\.\d+)?)"/g)].map((match) => Number(match[1])),
  ].filter(Number.isFinite);
  const colors = uniqueSorted([...source.matchAll(/#([0-9a-fA-F]{6})\b/g)].map((match) => `#${(match[1] ?? '').toLowerCase()}`));
  const requested = {
    border: countValue(borderWidths, REQUESTED_STYLE.border),
    radius26: countValue(radii, REQUESTED_STYLE.radii[0]),
    radius22: countValue(radii, REQUESTED_STYLE.radii[1]),
    font110: countValue(fontSizes, REQUESTED_STYLE.fontSizes[0]),
    font42: countValue(fontSizes, REQUESTED_STYLE.fontSizes[1]),
    font36: countValue(fontSizes, REQUESTED_STYLE.fontSizes[2]),
    font30: countValue(fontSizes, REQUESTED_STYLE.fontSizes[3]),
    colorF27200: countColour(colors, REQUESTED_STYLE.colors[0]),
    color5E5E5E: countColour(colors, REQUESTED_STYLE.colors[1]),
    colorD5D5D5: countColour(colors, REQUESTED_STYLE.colors[2]),
    plus52: countValue(plus.heights, REQUESTED_STYLE.plus),
    multiply36: countValue(multiply.heights, REQUESTED_STYLE.multiply),
  };

  const row: Omit<CensusRow, 'featureKeys'> = {
    slug,
    referenceHtml,
    image: join('images', `${slug}.webp`),
    title,
    canvas: { width, height },
    features: {
      domDepth: maxDepth(tree),
      panelDepth: panelDepth(panels),
      repeat,
      residuals: plus.residual,
      sideInputs: uniqueSorted(sideInputs),
      detailBodies,
      moe,
      noteLanes,
      crossRowConnections,
      branch,
      paint,
      detailTitles,
      plus,
      multiply,
    },
    style: {
      borderWidths: [...new Set(borderWidths)].sort((first, second) => first - second),
      radii: [...new Set(radii)].sort((first, second) => first - second),
      fontSizes: [...new Set(fontSizes)].sort((first, second) => first - second),
      colors,
      requested,
    },
  };
  return { row: { ...row, featureKeys: featureKeys(row) }, elements: elementRows(shapes) };
}

function greedyRepresentatives(rows: readonly CensusRow[]): string[] {
  const uncovered = new Set(rows.flatMap((row) => row.featureKeys));
  const remaining = new Set(rows.map((row) => row.slug));
  const selected: string[] = [];
  while (uncovered.size > 0) {
    let best: CensusRow | undefined;
    let bestGain = 0;
    for (const row of rows) {
      if (!remaining.has(row.slug)) continue;
      const gain = row.featureKeys.filter((key) => uncovered.has(key)).length;
      if (gain > bestGain || (gain === bestGain && gain > 0 && (best === undefined || row.slug.localeCompare(best.slug) < 0))) {
        best = row;
        bestGain = gain;
      }
    }
    if (best === undefined) break;
    selected.push(best.slug);
    remaining.delete(best.slug);
    for (const key of best.featureKeys) uncovered.delete(key);
  }
  return selected;
}

function selectHoldout(rows: readonly CensusRow[], representatives: readonly string[], count: number): string[] {
  const excluded = new Set(representatives);
  const candidates = rows.filter((row) => !excluded.has(row.slug));
  const signature = (row: CensusRow): string => [
    row.features.detailBodies.join('+') || 'none',
    row.features.noteLanes.join('+') || 'none',
    `depth-${row.features.panelDepth}`,
    `residuals-${row.features.residuals}`,
    row.features.repeat.present ? 'repeat' : 'no-repeat',
  ].join('|');
  const groups = new Map<string, CensusRow[]>();
  for (const row of candidates) {
    const key = row.features.detailBodies.join('+') || 'none';
    const rows = groups.get(key) ?? [];
    rows.push(row);
    groups.set(key, rows);
  }
  const hash = (value: string): number => {
    let result = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
      result ^= value.charCodeAt(index);
      result = Math.imul(result, 16777619);
    }
    return result >>> 0;
  };
  const ordered = [...groups.entries()].sort(([firstKey, first], [secondKey, second]) =>
    second.length - first.length || firstKey.localeCompare(secondKey),
  );
  const selected: string[] = [];
  for (const [key, rows] of ordered) {
    const row = [...rows].sort((first, second) => hash(`${key}:${first.slug}`) - hash(`${key}:${second.slug}`))[0];
    if (row === undefined) continue;
    selected.push(row.slug);
    if (selected.length === count) return selected;
  }
  for (const row of candidates.sort((first, second) => first.slug.localeCompare(second.slug))) {
    if (selected.length === count) break;
    if (!selected.includes(row.slug)) selected.push(row.slug);
  }
  return selected;
}

function increment(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

function summarize(rows: readonly CensusRow[]): Census['summary'] {
  const featureCounts: Record<string, number> = {};
  const styleCounts: Record<string, number> = {};
  for (const row of rows) {
    for (const key of row.featureKeys) increment(featureCounts, key);
    for (const [key, value] of Object.entries(row.style.requested)) {
      if (value > 0) increment(styleCounts, key);
    }
  }
  return {
    featureCounts: Object.fromEntries(Object.entries(featureCounts).sort(([first], [second]) => first.localeCompare(second))),
    styleCounts: Object.fromEntries(Object.entries(styleCounts).sort(([first], [second]) => first.localeCompare(second))),
  };
}

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : process.argv[index + 1] ?? fallback;
}

const corpus = corpusRoot(option, PACKAGE);
const output = resolve(PACKAGE, option('--output', DEFAULT_OUTPUT));
const expected = Number(option('--expect', '132'));
const reproduction = join(corpus, 'reproduction');
if (!existsSync(reproduction)) throw new Error(`reproduction directory not found: ${reproduction}`);
const slugs = readdirSync(reproduction, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((slug) => readdirSync(join(reproduction, slug)).some((name) => /^workbuddy__.*\.html$/.test(name)))
  .sort();
if (slugs.length !== expected) throw new Error(`expected ${expected} reference HTML files, found ${slugs.length}`);
const measured = slugs.map((slug) => measureSlug(corpus, slug));
const rows = measured.map((entry) => entry.row);
const representatives = greedyRepresentatives(rows);
const extraHoldout = option('--holdout-extra', '').split(',').filter(Boolean);
const holdout = [...new Set([...selectHoldout(rows, representatives, 5), ...extraHoldout])]
  .filter((slug) => rows.some((row) => row.slug === slug) && !representatives.includes(slug));
const census: Census = {
  schema: SCHEMA,
  corpus,
  count: rows.length,
  rows,
  summary: summarize(rows),
  representatives,
  holdout,
};
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(census, null, 2)}\n`);
const elementsOutput = resolve(PACKAGE, option('--elements', DEFAULT_ELEMENTS));
writeFileSync(elementsOutput, `${JSON.stringify({
  schema: 'llm-arch-diagram.corpus-elements/1',
  count: measured.length,
  elements: Object.fromEntries(measured.map((entry) => [entry.row.slug, entry.elements])),
}, null, 2)}\n`);
console.log(JSON.stringify({
  output,
  elements: relative(PACKAGE, elementsOutput),
  count: rows.length,
  representatives,
  holdout,
  mode: {
    border: mode(rows.flatMap((row) => row.style.borderWidths)),
    radius: mode(rows.flatMap((row) => row.style.radii)),
    fontSize: mode(rows.flatMap((row) => row.style.fontSizes)),
  },
}, null, 2));
