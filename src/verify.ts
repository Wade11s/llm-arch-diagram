import type {
  BoxTone,
  Connection,
  Diagnostic,
  MeasuredNote,
  MeasuredText,
  Metrics,
  PlacedDiagram,
  PlacedNode,
  PlacedNodeKind,
  PlacedPart,
  Point,
  PortName,
  Rect,
  ResolvedPort,
  RichRun,
  RichText,
  TextWeight,
  Wire,
  WireKind,
} from './model.ts';
import { checkPlaced } from './check.ts';
import { DEFAULT_METRICS } from './metrics.ts';
import { segmentEntersRect } from './geometry.ts';
import { measureRichText } from './text-width.ts';

/**
 * The minimum contrast ratio a text colour must reach against its background.
 *
 * The basis is WCAG 1.4.3 for large text, 3.0:1. Every label in a diagram is
 * large enough for that tier, and the package's own type sizes stay above it.
 */
export const MIN_TEXT_CONTRAST = 3;

export interface VerifyResult {
  readonly diagnostics: readonly Diagnostic[];
  readonly placed: PlacedDiagram;
}

type HtmlChild = HtmlElement | string;

interface HtmlElement {
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly classes: readonly string[];
  readonly style: Readonly<Record<string, string>>;
  readonly children: readonly HtmlChild[];
  readonly order: number;
  parent?: HtmlElement;
}

interface Declaration {
  readonly property: string;
  readonly value: string;
}

interface CssRule {
  readonly selectors: readonly string[];
  readonly declarations: readonly Declaration[];
  readonly order: number;
}

interface Stylesheet {
  readonly custom: ReadonlyMap<string, string>;
  readonly rules: readonly CssRule[];
}

interface Entry {
  readonly element: HtmlElement;
  readonly node: PlacedNode;
  readonly depth: number;
  readonly zIndex: number;
  readonly fillColour?: string;
}

const VOID_TAGS = new Set(['br', 'meta', 'link', 'img', 'input', 'hr', 'use']);
const WIRE_FROM = `data-from`;
const WIRE_TO = `data-to`;

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  '#39': "'",
  '#x27': "'",
};

function decodeText(value: string): string {
  return value.replace(/&(#?[A-Za-z0-9]+);/g, (match: string, name: string) => ENTITIES[name] ?? match);
}

function parseAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of source.matchAll(/([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*"([^"]*)"/g)) {
    const name = match[1];
    const value = match[2];
    if (name !== undefined && value !== undefined) attrs[name] = decodeText(value);
  }
  return attrs;
}

function parseInlineStyle(source: string | undefined): Record<string, string> {
  const style: Record<string, string> = {};
  if (source === undefined) return style;
  for (const part of source.split(';')) {
    const index = part.indexOf(':');
    if (index < 0) continue;
    const property = part.slice(0, index).trim().toLowerCase();
    const value = part.slice(index + 1).trim();
    if (property !== '' && value !== '') style[property] = value;
  }
  return style;
}

function makeElement(tag: string, attrs: Record<string, string>, order: number): HtmlElement {
  const classes = (attrs.class ?? '').split(/\s+/).filter((name) => name !== '');
  return {
    tag: tag.toLowerCase(),
    attrs,
    classes,
    style: parseInlineStyle(attrs.style),
    children: [],
    order,
  };
}

function parseHtml(source: string): HtmlElement {
  const root: HtmlElement = {
    tag: '#document',
    attrs: {},
    classes: [],
    style: {},
    children: [],
    order: -1,
  };
  const stack: HtmlElement[] = [root];
  let order = 0;
  let index = 0;
  const append = (child: HtmlChild): void => {
    const current = stack[stack.length - 1];
    if (current === undefined) return;
    (current.children as HtmlChild[]).push(child);
    if (typeof child !== 'string') child.parent = current;
  };
  while (index < source.length) {
    const open = source.indexOf('<', index);
    if (open < 0) {
      append(decodeText(source.slice(index)));
      break;
    }
    if (open > index) append(decodeText(source.slice(index, open)));
    const close = source.indexOf('>', open);
    if (close < 0) break;
    const raw = source.slice(open + 1, close);
    index = close + 1;
    if (raw.startsWith('!--') || raw.startsWith('!')) continue;
    const closing = raw.startsWith('/');
    const selfClosing = raw.endsWith('/');
    const body = raw.slice(closing ? 1 : 0, selfClosing ? raw.length - 1 : raw.length).trim();
    if (body === '') continue;
    const name = /^[A-Za-z][-A-Za-z0-9_:]*/.exec(body)?.[0] ?? '';
    if (name === '') continue;
    if (closing) {
      const tag = name.toLowerCase();
      for (let level = stack.length - 1; level > 0; level -= 1) {
        if (stack[level]?.tag === tag) {
          stack.length = level;
          break;
        }
      }
      continue;
    }
    const attrs = parseAttrs(body.slice(name.length));
    const element = makeElement(name, attrs, order);
    order += 1;
    append(element);
    if (!selfClosing && !VOID_TAGS.has(element.tag)) stack.push(element);
  }
  return root;
}

function textContent(element: HtmlElement): string {
  let text = '';
  for (const child of element.children) {
    text += typeof child === 'string' ? child : textContent(child);
  }
  return text;
}

function descendants(element: HtmlElement): HtmlElement[] {
  const found: HtmlElement[] = [];
  for (const child of element.children) {
    if (typeof child === 'string') continue;
    found.push(child, ...descendants(child));
  }
  return found;
}

function parseCss(css: string): Stylesheet {
  const custom = new Map<string, string>();
  const rules: CssRule[] = [];
  let order = 0;
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectorText = match[1] ?? '';
    const body = match[2] ?? '';
    const declarations: Declaration[] = [];
    for (const part of body.split(';')) {
      const index = part.indexOf(':');
      if (index < 0) continue;
      const property = part.slice(0, index).trim().toLowerCase();
      const value = part.slice(index + 1).trim();
      if (property !== '' && value !== '') declarations.push({ property, value });
    }
    const selectors = selectorText.split(',').map((selector) => selector.trim()).filter((selector) => selector !== '');
    if (selectors.includes(':root')) {
      for (const declaration of declarations) {
        if (declaration.property.startsWith('--')) custom.set(declaration.property, declaration.value);
      }
      continue;
    }
    if (selectors.length === 0 || declarations.length === 0) continue;
    rules.push({ selectors, declarations, order });
    order += 1;
  }
  return { custom, rules };
}

function compoundMatches(element: HtmlElement, compound: string): boolean {
  if (compound === '*') return true;
  const parsed = /^([A-Za-z][-A-Za-z0-9_]*)?((?:\.[-A-Za-z0-9_]+)*)$/.exec(compound);
  if (parsed === null) return false;
  const tag = parsed[1];
  const classes = (parsed[2] ?? '').split('.').filter((name) => name !== '');
  if (tag !== undefined && element.tag !== tag.toLowerCase()) return false;
  return classes.every((name) => element.classes.includes(name));
}

function selectorMatches(element: HtmlElement, selector: string): boolean {
  const parts = selector.trim().split(/\s+/).filter((part) => part !== '');
  if (parts.length === 0) return false;
  let level = parts.length - 1;
  const last = parts[level];
  if (last === undefined || !compoundMatches(element, last)) return false;
  level -= 1;
  let current = element.parent;
  while (level >= 0) {
    if (current === undefined) return false;
    const compound = parts[level];
    if (compound !== undefined && compoundMatches(current, compound)) level -= 1;
    current = current.parent;
  }
  return true;
}

function specificity(selector: string): number {
  let score = 0;
  for (const compound of selector.trim().split(/\s+/).filter((part) => part !== '')) {
    const parsed = /^([A-Za-z][-A-Za-z0-9_]*)?((?:\.[-A-Za-z0-9_]+)*)$/.exec(compound);
    if (parsed === null) continue;
    if (parsed[1] !== undefined) score += 1;
    score += (parsed[2] ?? '').split('.').filter((name) => name !== '').length * 10;
  }
  return score;
}

function rawDeclaration(element: HtmlElement, property: string, sheet: Stylesheet): string | undefined {
  let best: { readonly score: number; readonly order: number; readonly value: string } | undefined;
  for (const rule of sheet.rules) {
    const matching = rule.selectors.filter((selector) => selectorMatches(element, selector));
    if (matching.length === 0) continue;
    const score = Math.max(...matching.map((selector) => specificity(selector)));
    for (const declaration of rule.declarations) {
      if (declaration.property !== property) continue;
      if (best === undefined || score > best.score || (score === best.score && rule.order >= best.order)) {
        best = { score, order: rule.order, value: declaration.value };
      }
    }
  }
  const inline = element.style[property];
  if (inline !== undefined) best = { score: 1000, order: 1_000_000, value: inline };
  return best?.value;
}

function resolvedProperty(element: HtmlElement, property: string, sheet: Stylesheet, depth = 0): string | undefined {
  if (depth > 20) return undefined;
  const raw = rawDeclaration(element, property, sheet);
  if (raw === undefined) {
    if (property === 'color' && element.parent !== undefined) {
      return resolvedProperty(element.parent, property, sheet, depth + 1);
    }
    return undefined;
  }
  return expandValue(element, raw.trim(), property, sheet, depth + 1);
}

function expandValue(
  element: HtmlElement,
  raw: string,
  property: string,
  sheet: Stylesheet,
  depth: number,
): string | undefined {
  if (depth > 20) return undefined;
  const variable = /^var\(\s*(--[-A-Za-z0-9_]+)\s*(?:,\s*([\s\S]+))?\)$/.exec(raw);
  if (variable !== null) {
    const name = variable[1] ?? '';
    const value = sheet.custom.get(name) ?? variable[2];
    return value === undefined ? undefined : expandValue(element, value.trim(), property, sheet, depth + 1);
  }
  if (/^inherit$/i.test(raw)) {
    return element.parent === undefined
      ? undefined
      : resolvedProperty(element.parent, property, sheet, depth + 1);
  }
  if (/^currentcolor$/i.test(raw)) return resolvedProperty(element, 'color', sheet, depth + 1);
  return raw;
}

function numberFromStyle(element: HtmlElement, property: string): number | undefined {
  const value = element.style[property];
  if (value === undefined) return undefined;
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(value.trim());
  return match === null ? undefined : Number(match[1]);
}

function numberFromAttr(element: HtmlElement, name: string): number | undefined {
  const value = element.attrs[name];
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function classValue(element: HtmlElement, prefix: string): string | undefined {
  for (const name of element.classes) {
    if (name.startsWith(prefix)) return name.slice(prefix.length);
  }
  return undefined;
}

function normalizeColour(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const match = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(value.trim());
  if (match === null) return undefined;
  const digits = match[1] ?? '';
  const full = digits.length === 3
    ? digits.split('').map((digit) => `${digit}${digit}`).join('')
    : digits;
  return `#${full.toLowerCase()}`;
}

function contrastRatio(first: string, second: string): number | undefined {
  const parse = (colour: string): [number, number, number] | undefined => {
    const match = /^#([0-9a-f]{6})$/.exec(colour);
    if (match === null) return undefined;
    const value = match[1] ?? '';
    return [
      Number.parseInt(value.slice(0, 2), 16),
      Number.parseInt(value.slice(2, 4), 16),
      Number.parseInt(value.slice(4, 6), 16),
    ];
  };
  const luminance = (colour: string): number | undefined => {
    const rgb = parse(colour);
    if (rgb === undefined) return undefined;
    const linear = rgb.map((channel) => {
      const scale = channel / 255;
      return scale <= 0.04045 ? scale / 12.92 : ((scale + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0);
  };
  const firstLum = luminance(first);
  const secondLum = luminance(second);
  if (firstLum === undefined || secondLum === undefined) return undefined;
  const lighter = Math.max(firstLum, secondLum);
  const darker = Math.min(firstLum, secondLum);
  return (lighter + 0.05) / (darker + 0.05);
}

function runsOf(element: HtmlElement): RichText {
  const runs: RichRun[] = [];
  for (const child of element.children) {
    if (typeof child === 'string') {
      if (child === '' || (child.trim() === '' && child.includes('\n'))) continue;
      runs.push(child);
      continue;
    }
    if (child.tag === 'em') {
      runs.push({ em: textContent(child) });
      continue;
    }
    if (child.tag === 'br') {
      runs.push({ br: true });
      continue;
    }
    if (child.classes.includes('atlas-runs')) runs.push(...runsOf(child));
  }
  return runs;
}

function runsContainer(element: HtmlElement): HtmlElement {
  const wrapper = element.children.find(
    (child): child is HtmlElement => typeof child !== 'string' && child.classes.includes('atlas-runs'),
  );
  return wrapper ?? element;
}

function weightOf(element: HtmlElement): TextWeight {
  return Number(element.style['font-weight']) === 700 ? 700 : 400;
}

function rectOf(element: HtmlElement): Rect | undefined {
  const x = numberFromStyle(element, 'left');
  const y = numberFromStyle(element, 'top');
  const width = numberFromStyle(element, 'width');
  const height = numberFromStyle(element, 'height');
  if (x === undefined || y === undefined || width === undefined || height === undefined) return undefined;
  return { x, y, width, height };
}

function paintWidth(measurement: MeasuredText): number {
  return measurement.lines.reduce((widest, line) => Math.max(widest, line), 0);
}

function textPaintRect(part: Extract<PlacedPart, { paint: 'text' }>, rect: Rect): Rect | undefined {
  const measurement = part.measurement;
  if (measurement === undefined) return undefined;
  const lineHeight = measurement.lineHeight ?? part.lineHeight ?? 0;
  if (lineHeight <= 0) return undefined;
  const width = Math.min(rect.width, paintWidth(measurement));
  const height = Math.min(rect.height, measurement.count * lineHeight);
  const x = part.align === 'center'
    ? rect.x + (rect.width - width) / 2
    : part.align === 'end'
      ? rect.x + rect.width - width
      : rect.x;
  return { x, y: rect.y, width, height };
}

function notePaintRect(part: Extract<PlacedPart, { paint: 'note' }>, rect: Rect): Rect {
  const measurements = [
    ...(part.measurement?.text === undefined ? [] : [part.measurement.text]),
    ...(part.measurement?.bullets ?? []),
  ];
  const width = measurements.length === 0
    ? rect.width
    : Math.min(rect.width, Math.max(...measurements.map((measurement) => paintWidth(measurement))));
  return { x: rect.x, y: rect.y, width, height: rect.height };
}

function partOf(element: HtmlElement, kind: PlacedNodeKind, accent: string | undefined): PlacedPart {
  if (element.tag === 'rect') {
    const fill = element.attrs.fill === 'none' ? 'none' : 'detail';
    const stroke = normalizeColour(element.attrs.stroke);
    return {
      paint: 'panel',
      fill,
      stroke: stroke !== undefined && stroke === accent ? 'accent' : 'ink',
      radius: numberFromAttr(element, 'rx') ?? 0,
      width: numberFromAttr(element, 'stroke-width') ?? 0,
      dashed: true,
      dash: (element.attrs['stroke-dasharray'] ?? '')
        .split(/\s+/)
        .map(Number)
        .filter((value) => Number.isFinite(value) && value > 0),
    };
  }

  if (element.classes.includes('atlas-box')) {
    const tone = (classValue(element, 'atlas-box--') ?? 'plain') as BoxTone;
    const fontSize = numberFromStyle(element, 'font-size') ?? DEFAULT_METRICS.type.node;
    const weight = weightOf(element);
    const lineHeight = numberFromStyle(element, 'line-height') ?? fontSize;
    const runs = runsOf(runsContainer(element));
    return {
      paint: 'box',
      tone,
      align: 'center',
      runs,
      fontSize,
      weight,
      lineHeight,
      measurement: measureRichText(runs, fontSize, weight, lineHeight),
      inset: numberFromStyle(element, 'padding-inline') ?? 0,
      radius: numberFromStyle(element, 'border-radius') ?? 0,
    };
  }

  if (element.classes.includes('atlas-panel')) {
    return {
      paint: 'panel',
      fill: element.classes.includes('atlas-panel--repeat') ? 'repeat' : 'outer',
      stroke: 'ink',
      radius: numberFromStyle(element, 'border-radius') ?? 0,
      width: numberFromStyle(element, 'border-width') ?? 0,
      dashed: false,
    };
  }

  if (element.classes.includes('atlas-operator')) {
    const glyph = textContent(element).trim() === '×' ? '×' : '+';
    const fontSize = numberFromStyle(element, 'font-size') ?? DEFAULT_METRICS.type.node;
    const weight = weightOf(element);
    return {
      paint: 'operator',
      operator: glyph === '×' ? 'multiply' : 'add',
      fontSize,
      weight,
      measurement: measureRichText([glyph], fontSize, weight, fontSize),
    };
  }

  if (element.classes.includes('atlas-badge')) {
    const text = textContent(element);
    const fontSize = numberFromStyle(element, 'font-size') ?? DEFAULT_METRICS.type.badge;
    const weight = weightOf(element);
    return {
      paint: 'badge',
      text,
      tone: element.classes.includes('atlas-badge--accent') ? 'accent' : 'ink',
      fontSize,
      weight,
      measurement: measureRichText([text], fontSize, weight, fontSize),
      radius: numberFromStyle(element, 'border-radius') ?? 0,
    };
  }

  if (element.classes.includes('atlas-brace')) {
    const svg = descendants(element).find((child) => child.tag === 'svg');
    const path = svg === undefined ? undefined : descendants(svg).find((child) => child.tag === 'path');
    const viewBox = (svg?.attrs.viewBox ?? '').split(/\s+/).map(Number);
    return {
      paint: 'brace',
      path: path?.attrs.d ?? '',
      units: {
        width: Number.isFinite(viewBox[2]) ? (viewBox[2] as number) : 1,
        height: Number.isFinite(viewBox[3]) ? (viewBox[3] as number) : 1,
      },
    };
  }

  if (element.classes.includes('atlas-ellipsis')) {
    const dot = descendants(element).find((child) => child.tag === 'i');
    return {
      paint: 'ellipsis',
      dot: dot === undefined ? 0 : numberFromStyle(dot, 'width') ?? 0,
      gap: numberFromStyle(element, 'gap') ?? 0,
    };
  }

  if (kind === 'note') {
    const fontSize = numberFromStyle(element, 'font-size') ?? DEFAULT_METRICS.type.note;
    const weight = weightOf(element);
    const lineHeight = numberFromStyle(element, 'line-height') ?? DEFAULT_METRICS.type.line;
    const note = descendants(element).find((child) => child.classes.includes('atlas-note'));
    const bullets = element.children
      .filter((child): child is HtmlElement => typeof child !== 'string' && child.classes.includes('atlas-bullet'));
    const runs = note === undefined ? undefined : runsOf(note);
    const measurement: MeasuredNote = {
      ...(runs === undefined ? {} : { text: measureRichText(runs, fontSize, weight, lineHeight) }),
      bullets: bullets.map((bullet) => measureRichText(
        runsOf(bullet),
        numberFromStyle(bullet, 'font-size') ?? DEFAULT_METRICS.type.bullet,
        weightOf(bullet),
        lineHeight,
      )),
    };
    return {
      paint: 'note',
      ...(runs === undefined ? {} : { runs }),
      bullets: bullets.map((bullet) => runsOf(bullet)),
      fontSize,
      weight,
      lineHeight,
      measurement,
    };
  }

  const tone = (classValue(element, 'atlas-text--') ?? 'ink') as 'ink' | 'muted' | 'accent' | 'title';
  const align = (classValue(element, 'atlas-align--') ?? 'start') as 'start' | 'center' | 'end';
  const fontSize = numberFromStyle(element, 'font-size') ?? DEFAULT_METRICS.type.node;
  const weight = weightOf(element);
  const lineHeight = numberFromStyle(element, 'line-height');
  const runs = runsOf(runsContainer(element));
  return {
    paint: 'text',
    runs,
    tone,
    align,
    fontSize,
    weight,
    ...(lineHeight === undefined ? {} : { lineHeight }),
    measurement: measureRichText(runs, fontSize, weight, lineHeight),
  };
}

function nodePath(key: string): string {
  return key.replace('#', '.');
}

function findWireKind(element: HtmlElement): WireKind | undefined {
  const kinds: readonly WireKind[] = ['flow', 'residual', 'side', 'detail', 'note'];
  for (const kind of kinds) {
    if (element.classes.includes(`atlas-wire--${kind}`)) return kind;
  }
  return undefined;
}

function parsePath(d: string): Point[] {
  const points: Point[] = [];
  for (const match of d.matchAll(/([ML])\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)) {
    points.push({ x: Number(match[2]), y: Number(match[3]) });
  }
  return points;
}

function wireSelector(from: string, to: string): string {
  return `wire[data-from="${from}"][data-to="${to}"]`;
}

function isOpaque(part: PlacedPart): boolean {
  if (part.paint === 'box') return true;
  return part.paint === 'panel' && part.fill !== 'none';
}

function paintedAbove(first: { readonly zIndex: number; readonly depth: number }, second: { readonly zIndex: number; readonly depth: number }): boolean {
  if (first.zIndex !== second.zIndex) return first.zIndex > second.zIndex;
  return first.depth > second.depth;
}

function rectContains(rect: Rect, point: Point): boolean {
  return point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
}

function intersects(first: Rect, second: Rect): boolean {
  return Math.min(first.x + first.width, second.x + second.width) > Math.max(first.x, second.x) &&
    Math.min(first.y + first.height, second.y + second.height) > Math.max(first.y, second.y);
}

function boundaryDistance(rect: Rect, point: Point): number {
  const inside = point.x > rect.x && point.x < rect.x + rect.width &&
    point.y > rect.y && point.y < rect.y + rect.height;
  if (inside) {
    return Math.min(
      point.x - rect.x,
      rect.x + rect.width - point.x,
      point.y - rect.y,
      rect.y + rect.height - point.y,
    );
  }
  const dx = Math.max(rect.x - point.x, 0, point.x - (rect.x + rect.width));
  const dy = Math.max(rect.y - point.y, 0, point.y - (rect.y + rect.height));
  return Math.hypot(dx, dy);
}

function labelInkBox(part: Extract<PlacedPart, { paint: 'box' | 'text' }>, rect: Rect, border: number): Rect | undefined {
  const measurement = part.measurement;
  if (measurement === undefined) return undefined;
  const lineHeight = part.paint === 'box' ? part.lineHeight : measurement.lineHeight ?? part.lineHeight ?? 0;
  if (lineHeight <= 0) return undefined;
  const width = paintWidth(measurement);
  const height = measurement.count * lineHeight;
  const x = part.paint === 'text'
    ? part.align === 'center'
      ? rect.x + (rect.width - width) / 2
      : part.align === 'end'
        ? rect.x + rect.width - width
        : rect.x
    : rect.x + (rect.width - width) / 2;
  const y = part.paint === 'text'
    ? rect.y
    : rect.y + border + (rect.height - border * 2 - height) / 2;
  return { x, y, width, height };
}

interface ParsedArtifact {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly PlacedNode[];
  readonly entries: readonly Entry[];
  readonly wires: readonly Wire[];
  readonly wireElements: readonly HtmlElement[];
  readonly main: HtmlElement;
  readonly sheet: Stylesheet;
  readonly accent: string | undefined;
  readonly title: string | undefined;
  readonly ink: string | undefined;
  readonly surface: string | undefined;
  readonly markerIds: ReadonlySet<string>;
}

function parseArtifact(html: string): ParsedArtifact | Diagnostic {
  const root = parseHtml(html);
  const main = descendants(root).find((element) => element.tag === 'main' && element.classes.includes('atlas'));
  if (main === undefined) {
    return { code: 'field.invalid', path: '<root>', message: 'no main.atlas element; this is not a rendered diagram' };
  }
  const width = numberFromStyle(main, 'width');
  const height = numberFromStyle(main, 'height');
  if (width === undefined || height === undefined) {
    return { code: 'field.invalid', path: '<root>', message: 'main.atlas has no width and height in px' };
  }
  const styleElement = descendants(root).find((element) => element.tag === 'style');
  const sheet = parseCss(styleElement === undefined ? '' : textContent(styleElement));
  const accent = normalizeColour(sheet.custom.get('--atlas-doc-accent'));
  const title = normalizeColour(sheet.custom.get('--atlas-doc-title'));
  const ink = normalizeColour(sheet.custom.get('--atlas-ink'));
  const surface = normalizeColour(sheet.custom.get('--atlas-surface'));
  const svg = descendants(main).find((element) => element.tag === 'svg' && element.classes.includes('atlas-wires'));
  const svgZ = svg === undefined ? 1 : Number(resolvedProperty(svg, 'z-index', sheet) ?? 1) || 1;
  const nodes: PlacedNode[] = [];
  const entries: Entry[] = [];
  const markerIds = new Set<string>();
  if (svg !== undefined) {
    for (const marker of descendants(svg)) {
      if (marker.tag === 'marker' && marker.attrs.id !== undefined) markerIds.add(marker.attrs.id);
    }
  }

  const addNode = (element: HtmlElement, node: PlacedNode, zIndex: number, fillColour?: string): void => {
    nodes.push(node);
    entries.push({
      element,
      node,
      depth: element.order,
      zIndex,
      ...(fillColour === undefined ? {} : { fillColour }),
    });
  };

  if (svg !== undefined) {
    for (const element of descendants(svg)) {
      if (element.tag !== 'rect') continue;
      const key = element.attrs['data-key'];
      const id = element.attrs['data-id'];
      const kind = element.attrs['data-kind'] as PlacedNodeKind | undefined;
      const x = numberFromAttr(element, 'x');
      const y = numberFromAttr(element, 'y');
      const rectWidth = numberFromAttr(element, 'width');
      const rectHeight = numberFromAttr(element, 'height');
      if (key === undefined || id === undefined || kind === undefined) continue;
      if (x === undefined || y === undefined || rectWidth === undefined || rectHeight === undefined) continue;
      const part = partOf(element, kind, accent);
      addNode(element, {
        key,
        id: id as PlacedNode['id'],
        path: nodePath(key),
        kind,
        rect: { x, y, width: rectWidth, height: rectHeight },
        part,
      }, svgZ, element.attrs.fill === 'none' ? undefined : normalizeColour(element.attrs.fill));
    }
  }

  const divs = descendants(main).filter(
    (element) => element.tag === 'div' && element.classes.includes('atlas-node') && element.attrs['data-key'] !== undefined,
  );
  for (const element of divs) {
    const key = element.attrs['data-key'];
    const id = element.attrs['data-id'];
    const kind = element.attrs['data-kind'] as PlacedNodeKind | undefined;
    const rect = rectOf(element);
    if (key === undefined || id === undefined || kind === undefined || rect === undefined) continue;
    const part = partOf(element, kind, accent);
    const zIndex = Number(resolvedProperty(element, 'z-index', sheet) ?? 0) || 0;
    const node: PlacedNode = {
      key,
      id: id as PlacedNode['id'],
      path: nodePath(key),
      kind,
      rect,
      part,
      ...(part.paint === 'text'
        ? (() => {
            const paint = textPaintRect(part, rect);
            return paint === undefined ? {} : { paintRect: paint };
          })()
        : {}),
      ...(part.paint === 'note' ? { paintRect: notePaintRect(part, rect) } : {}),
    };
    addNode(element, node, zIndex);
    if (part.paint === 'panel') {
      const fill = normalizeColour(resolvedProperty(element, 'background', sheet));
      const entry = entries[entries.length - 1];
      if (entry !== undefined && fill !== undefined) {
        (entry as { fillColour?: string }).fillColour = fill;
      }
    }
  }

  const wires: Wire[] = [];
  const wireElements: HtmlElement[] = [];
  if (svg !== undefined) {
    for (const element of descendants(svg)) {
      if (element.tag !== 'path' || !element.classes.includes('atlas-wire')) continue;
      const kind = findWireKind(element);
      if (kind === undefined) continue;
      const from = element.attrs[WIRE_FROM] ?? '';
      const to = element.attrs[WIRE_TO] ?? '';
      const points = parsePath(element.attrs.d ?? '');
      const markerEnd = element.attrs['marker-end'];
      const arrow = markerEnd === undefined ? false : undefined;
      wires.push({
        from,
        to,
        kind,
        points,
        ...(element.classes.includes('atlas-wire--accent') ? { accent: true } : {}),
        ...(arrow === false ? { arrow: false as const } : {}),
      });
      wireElements.push(element);
    }
  }

  return {
    width,
    height,
    nodes,
    entries,
    wires,
    wireElements,
    main,
    sheet,
    accent,
    title,
    ink,
    surface,
    markerIds,
  };
}

function buildMetrics(parsed: ParsedArtifact): Metrics {
  const stroke = /^(-?\d+(?:\.\d+)?)px$/.exec(parsed.sheet.custom.get('--atlas-stroke') ?? '');
  const border = stroke === null ? DEFAULT_METRICS.panel.border : Number(stroke[1]);
  const bullet = parsed.entries
    .map((entry) => entry.node.part)
    .filter((part): part is Extract<PlacedPart, { paint: 'note' }> => part.paint === 'note')
    .flatMap((part) => part.measurement?.bullets ?? [])
    .map((measurement) => measurement.fontSize)
    .find((size) => Number.isFinite(size));
  return {
    ...DEFAULT_METRICS,
    panel: { ...DEFAULT_METRICS.panel, border },
    type: { ...DEFAULT_METRICS.type, ...(bullet === undefined ? {} : { bullet }) },
  };
}

function connectionMetadata(wires: readonly Wire[]): {
  readonly ports: readonly ResolvedPort[];
  readonly connections: readonly Connection[];
} {
  const ports: ResolvedPort[] = [];
  const connections: Connection[] = [];
  for (const [index, wire] of wires.entries()) {
    const first = wire.points[0];
    const last = wire.points[wire.points.length - 1];
    if (first === undefined || last === undefined || wire.points.length < 2) continue;
    const selector = wireSelector(wire.from, wire.to);
    const from = { owner: wire.from, name: `verify.from.${index}` as PortName };
    const to = { owner: wire.to, name: `verify.to.${index}` as PortName };
    ports.push(
      {
        ref: from,
        path: selector,
        anchor: { kind: 'point', at: { x: 0, y: 0 } },
        local: first,
        point: first,
        direction: 'none',
        io: 'out',
        kinds: [wire.kind],
      },
      {
        ref: to,
        path: selector,
        anchor: { kind: 'point', at: { x: 0, y: 0 } },
        local: last,
        point: last,
        direction: 'none',
        io: 'in',
        kinds: [wire.kind],
      },
    );
    connections.push({
      from,
      to,
      kind: wire.kind,
      path: selector,
      via: wire.points.slice(1, -1),
      ...(wire.arrow === false ? { arrow: false as const } : {}),
      ...(wire.kind === 'residual' ? { shared: true } : {}),
    });
  }
  return { ports, connections };
}

function nodeOf(parsed: ParsedArtifact, key: string): PlacedNode | undefined {
  return parsed.nodes.find((node) => node.key === key);
}

function entryOf(parsed: ParsedArtifact, path: string): Entry | undefined {
  return parsed.entries.find((entry) => entry.node.path === path);
}

function containsRect(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height;
}

function containerOverlap(outer: Entry, inner: Entry): boolean {
  if (outer.node.part.paint !== 'panel') return false;
  if (inner.node.part.paint === 'panel') return containsRect(outer.node.rect, inner.node.rect);
  return paintedAbove(
    { zIndex: inner.zIndex, depth: inner.depth },
    { zIndex: outer.zIndex, depth: outer.depth },
  );
}

function dropContainerOverlaps(diagnostics: readonly Diagnostic[], parsed: ParsedArtifact): Diagnostic[] {
  return diagnostics.filter((diagnostic) => {
    if (diagnostic.code !== 'layout.overlap') return true;
    const second = entryOf(parsed, diagnostic.path);
    const firstPath = / overlaps .+ at (.+)$/.exec(diagnostic.message)?.[1];
    const first = firstPath === undefined ? undefined : entryOf(parsed, firstPath);
    if (second === undefined || first === undefined) return true;
    return !containerOverlap(first, second) && !containerOverlap(second, first);
  });
}

function wireFindings(parsed: ParsedArtifact): Diagnostic[] {
  const found: Diagnostic[] = [];
  const svg = descendants(parsed.main).find((element) => element.tag === 'svg' && element.classes.includes('atlas-wires'));
  const svgZ = svg === undefined ? 1 : Number(resolvedProperty(svg, 'z-index', parsed.sheet) ?? 1) || 1;

  for (const [index, wire] of parsed.wires.entries()) {
    const element = parsed.wireElements[index];
    if (element === undefined) continue;
    const selector = wireSelector(wire.from, wire.to);

    if (wire.points.length < 2) {
      found.push({
        code: 'connection.endpoint',
        path: selector,
        message: `${wire.kind} wire has fewer than two points`,
      });
    }

    const markerEnd = element.attrs['marker-end'];
    const dashed = wire.kind === 'detail' || wire.kind === 'note' ||
      (resolvedProperty(element, 'stroke-dasharray', parsed.sheet) ?? '') !== '';
    if (markerEnd !== undefined && dashed) {
      found.push({
        code: 'connection.marker',
        path: selector,
        message: `dashed ${wire.kind} leader ${selector} must not carry a marker`,
      });
    }
    if (markerEnd !== undefined) {
      const id = /url\(#([^)]+)\)/.exec(markerEnd)?.[1];
      if (id === undefined || !parsed.markerIds.has(id)) {
        found.push({
          code: 'connection.marker',
          path: selector,
          message: `marker-end names no marker definition`,
        });
      }
    }

    for (const end of ['from', 'to'] as const) {
      const key = end === 'from' ? wire.from : wire.to;
      const node = nodeOf(parsed, key);
      if (node === undefined) continue;
      if (node.kind === 'stack' || node.kind === 'detail') continue;
      if (node.rect.width <= 0 || node.rect.height <= 0) continue;
      const point = end === 'from' ? wire.points[0] : wire.points[wire.points.length - 1];
      if (point === undefined) continue;
      const distance = boundaryDistance(node.rect, point);
      if (distance <= 1) continue;
      const centre = { x: node.rect.x + node.rect.width / 2, y: node.rect.y + node.rect.height / 2 };
      const outside = point.x < node.rect.x || point.x > node.rect.x + node.rect.width ||
        point.y < node.rect.y || point.y > node.rect.y + node.rect.height;
      if (outside && (Math.abs(point.x - centre.x) <= 1 || Math.abs(point.y - centre.y) <= 1)) continue;
      found.push({
        code: 'connection.endpoint',
        path: selector,
        message: `${end} endpoint ${point.x},${point.y} is ${Math.round(distance)}px from ${node.kind} ${node.key}`,
      });
    }

    for (const entry of parsed.entries) {
      if (!isOpaque(entry.node.part)) continue;
      const above = paintedAbove(
        { zIndex: entry.zIndex, depth: entry.depth },
        { zIndex: svgZ, depth: element.order },
      );
      if (!above) continue;
      const crosses = wire.points.some((point, pointIndex) => {
        if (pointIndex === 0) return false;
        const start = wire.points[pointIndex - 1];
        return start !== undefined && segmentEntersRect(start, point, entry.node.rect);
      });
      if (!crosses) continue;
      found.push({
        code: 'paint.order',
        path: entry.node.path,
        message: `${entry.node.kind} ${entry.node.key} is painted above ${wire.kind} ${selector}`,
      });
    }
  }

  const notes = parsed.entries.filter((entry) => entry.node.part.paint === 'note');
  const others = parsed.entries.filter((entry) => entry.node.part.paint !== 'note');
  if (others.length > 0) {
    const footer = Math.max(...others.map((entry) => entry.node.rect.y + entry.node.rect.height));
    const header = Math.min(...others.map((entry) => entry.node.rect.y));
    const detailPanels = parsed.nodes.filter(
      (node) => node.kind === 'detail' && node.part.paint === 'panel',
    );
    for (const note of notes) {
      const rect = note.node.rect;
      const inFooter = rect.y >= footer;
      const inHeader = rect.y + rect.height <= header;
      if (!inFooter && !inHeader) continue;
      for (const wire of parsed.wires) {
        if (wire.kind !== 'note' || wire.from !== note.node.key) continue;
        const target = nodeOf(parsed, wire.to);
        if (target === undefined) continue;
        const targetCentre = { x: target.rect.x + target.rect.width / 2, y: target.rect.y + target.rect.height / 2 };
        const inDetailBand = target.kind === 'detail' ||
          detailPanels.some((panel) => rectContains(panel.rect, targetCentre));
        if (!inDetailBand) continue;
        found.push({
          code: 'relation.band',
          path: note.node.path,
          message: `note sits in the ${inFooter ? 'footer' : 'header'} lane but its leader ends on ${target.kind} ${target.key} in the detail band`,
        });
      }
    }
  }

  return found;
}

function textFindings(parsed: ParsedArtifact, metrics: Metrics): Diagnostic[] {
  const found: Diagnostic[] = [];
  const fallbackInk = parsed.ink ?? '#000000';
  const surface = parsed.surface ?? '#ffffff';

  const backgroundOf = (entry: Entry): string | undefined => {
    if (entry.node.part.paint === 'panel' || entry.node.part.paint === 'box' ||
      entry.node.part.paint === 'badge' || entry.node.part.paint === 'operator') {
      const own = entry.fillColour ?? normalizeColour(resolvedProperty(entry.element, 'background', parsed.sheet));
      if (own !== undefined) return own;
    }
    const centre = {
      x: entry.node.rect.x + entry.node.rect.width / 2,
      y: entry.node.rect.y + entry.node.rect.height / 2,
    };
    const behind = parsed.entries
      .filter((candidate) => candidate.node.part.paint === 'panel' && candidate.node.part.fill !== 'none')
      .filter((candidate) => rectContains(candidate.node.rect, centre))
      .filter((candidate) => paintedAbove(
        { zIndex: entry.zIndex, depth: entry.depth },
        { zIndex: candidate.zIndex, depth: candidate.depth },
      ))
      .sort((first, second) => first.zIndex - second.zIndex || first.depth - second.depth)
      .at(-1);
    if (behind !== undefined) {
      const fill = behind.fillColour ?? normalizeColour(resolvedProperty(behind.element, 'background', parsed.sheet));
      if (fill !== undefined) return fill;
    }
    return normalizeColour(resolvedProperty(parsed.main, 'background', parsed.sheet)) ?? surface;
  };

  for (const entry of parsed.entries) {
    const part = entry.node.part;
    if (!['box', 'text', 'note', 'badge', 'operator'].includes(part.paint)) continue;

    const colour = normalizeColour(resolvedProperty(entry.element, 'color', parsed.sheet)) ?? fallbackInk;
    const background = backgroundOf(entry);
    if (background === undefined || colour === undefined) continue;
    const ratio = contrastRatio(colour, background);
    if (ratio === undefined) continue;
    if (parsed.title !== undefined && colour === parsed.title) continue;
    if (ratio < MIN_TEXT_CONTRAST) {
      found.push({
        code: 'text.contrast',
        path: entry.node.path,
        message: `${part.paint} text ${colour} on ${background} has contrast ${ratio.toFixed(2)}:1, below ${MIN_TEXT_CONTRAST}:1`,
      });
    }

    if (part.paint !== 'note' && part.paint !== 'text') continue;
    if (parsed.title !== undefined && colour === parsed.title) continue;
    for (const em of descendants(entry.element).filter((child) => child.tag === 'em')) {
      const emColour = normalizeColour(resolvedProperty(em, 'color', parsed.sheet));
      if (emColour === undefined) continue;
      if (parsed.accent !== undefined && emColour === parsed.accent) continue;
      found.push({
        code: 'text.emphasis',
        path: entry.node.path,
        message: `emphasis "${textContent(em)}" resolves to ${emColour}, not the document accent ${parsed.accent ?? '<none>'}`,
      });
    }
  }

  for (const entry of parsed.entries) {
    const display = resolvedProperty(entry.element, 'display', parsed.sheet);
    if (display !== 'flex') continue;
    const runs = entry.element.children.filter(
      (child): child is HtmlElement => typeof child !== 'string' && (child.tag === 'em' || child.tag === 'br'),
    );
    const looseText = entry.element.children.filter(
      (child) => typeof child === 'string' && child.trim() !== '',
    );
    const hasElementChild = entry.element.children.some((child) => typeof child !== 'string');
    if (runs.length === 0 && !(looseText.length > 0 && hasElementChild)) continue;
    found.push({
      code: 'runs.layout',
      path: entry.node.path,
      message: `${entry.node.kind} runs are direct children of a flex container; wrap them in one .atlas-runs span`,
    });
  }

  for (const entry of parsed.entries) {
    const part = entry.node.part;
    if (part.paint !== 'badge') continue;
    const owner = parsed.entries.find((candidate) =>
      candidate.node.id === entry.node.id &&
      candidate.node.key !== entry.node.key &&
      (candidate.node.part.paint === 'box' || candidate.node.part.paint === 'text'),
    );
    if (owner === undefined) continue;
    const ownerPart = owner.node.part;
    if (ownerPart.paint !== 'box' && ownerPart.paint !== 'text') continue;
    const label = labelInkBox(ownerPart, owner.node.rect, metrics.panel.border);
    if (label === undefined || !intersects(label, entry.node.rect)) continue;
    found.push({
      code: 'badge.overlap',
      path: entry.node.path,
      message: `badge covers the measured label of ${owner.node.key}`,
    });
  }

  return found;
}

/**
 * Verify a rendered diagram from its HTML alone.
 *
 * The parser reads only the package's own markup, reconstructs the placed
 * diagram, and runs the geometry checks plus the relationships a single
 * artifact can prove: paint order, run wrappers, emphasis colour, badge
 * clearance, dashed leaders, text contrast, and note bands. It measures text
 * with the package advance table. It does not rasterise fonts, read a
 * reference image, or lay the document out in a browser.
 */
export function verifyHtml(html: string): VerifyResult {
  const parsed = parseArtifact(html);
  if ('code' in parsed) {
    return {
      diagnostics: [parsed],
      placed: { width: 0, height: 0, nodes: [], wires: [] },
    };
  }
  const metrics = buildMetrics(parsed);
  const metadata = connectionMetadata(parsed.wires);
  const placed: PlacedDiagram = {
    width: parsed.width,
    height: parsed.height,
    nodes: parsed.nodes,
    wires: parsed.wires,
    ports: metadata.ports,
    connections: metadata.connections,
  };
  const diagnostics = [
    ...dropContainerOverlaps(checkPlaced(placed, metrics), parsed),
    ...wireFindings(parsed),
    ...textFindings(parsed, metrics),
  ];
  const seen = new Set<string>();
  return {
    diagnostics: diagnostics
      .filter((diagnostic) => {
        const key = `${diagnostic.code}\u0000${diagnostic.path}\u0000${diagnostic.message}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((first, second) =>
        first.path.localeCompare(second.path) ||
        first.code.localeCompare(second.code) ||
        first.message.localeCompare(second.message),
      ),
    placed,
  };
}
