// Builds the raw scene oracle: one DOM/SVG measurement per reference HTML.
//
// Usage:
//   bun scripts/corpus-scene.ts                 # measure every census row
//   bun scripts/corpus-scene.ts --samples a,b   # measure a subset
//   bun scripts/corpus-scene.ts --write         # also write docs/corpus/scene
//
// Raw browser output lands in .pstack/corpus-scene/<slug>/raw.json. The
// normalized scene in docs/corpus/scene/<slug>.json carries the same elements
// with a 2000px-wide canvas, a derived role, and a panel depth.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { corpusRoot } from './corpus.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const SCHEMA = 'llm-arch-diagram.corpus-scene/1';
const CANVAS_WIDTH = 2000;
const DEFAULT_CENSUS = join(PACKAGE, 'docs', 'corpus', 'census.json');
const DEFAULT_OUTPUT = join(PACKAGE, 'docs', 'corpus', 'scene');
const DEFAULT_ARTIFACTS = join(PACKAGE, '.pstack', 'corpus-scene');

interface Canvas {
  readonly width: number;
  readonly height: number;
}

interface CensusRow {
  readonly slug: string;
  readonly referenceHtml: string;
  readonly canvas: Canvas;
}

interface Census {
  readonly rows: readonly CensusRow[];
}

interface RawStyle {
  readonly color: string;
  readonly background: string;
  readonly borderWidth: string;
  readonly borderColor: string;
  readonly borderStyle: string;
  readonly radius: string;
  readonly fontFamily: string;
  readonly fontSize: string;
  readonly fontWeight: string;
  readonly lineHeight: string;
  readonly letterSpacing: string;
  readonly textAlign: string;
  readonly position: string;
  readonly display: string;
  readonly opacity: string;
  readonly zIndex: string;
  readonly transform: string | null;
  readonly whiteSpace: string;
}

interface RawElement {
  readonly i: number;
  readonly parent: number | null;
  readonly tag: string;
  readonly id: string | null;
  readonly cls: string | null;
  readonly rect: readonly [number, number, number, number];
  readonly style: RawStyle;
  readonly text: string;
  readonly innerText: string;
  readonly visible: boolean;
  readonly children: number;
  readonly d?: string;
  readonly markerStart?: string;
  readonly markerEnd?: string;
  readonly dash?: string;
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: string;
  readonly attrs?: Readonly<Record<string, string>>;
}

interface RawScene {
  readonly canvas: Canvas;
  readonly meta: readonly { readonly name: string | null; readonly content: string | null }[];
  readonly title: string;
  readonly body: RawStyle;
  readonly elements: readonly RawElement[];
  readonly markers: readonly RawMarker[];
}

interface RawMarker {
  readonly id: string | null;
  readonly markerWidth: string | null;
  readonly markerHeight: string | null;
  readonly refX: string | null;
  readonly refY: string | null;
  readonly orient: string | null;
  readonly units: string | null;
  readonly d: string | null;
  readonly fill: string | null;
  readonly viewBox: string | null;
  readonly rect: readonly [number, number, number, number];
}

export type SceneRole =
  | 'canvas'
  | 'panel'
  | 'box'
  | 'label'
  | 'title'
  | 'operator'
  | 'operator-part'
  | 'badge'
  | 'note-glyph'
  | 'path'
  | 'svg-shape'
  | 'svg-text'
  | 'decoration';

export interface SceneStyle {
  readonly fill: string | null;
  readonly stroke: string | null;
  readonly strokeWidth: number;
  readonly dash: number[] | null;
  readonly radius: number;
  readonly color: string | null;
  readonly fontSize: number | null;
  readonly fontWeight: number | null;
  readonly fontFamily: string | null;
  readonly lineHeight: number | null;
  readonly letterSpacing: number;
  readonly textAlign: string;
  readonly opacity: number;
  readonly zIndex: number | null;
}

export interface SceneElement {
  readonly i: number;
  readonly parent: number | null;
  readonly tag: string;
  readonly id: string | null;
  readonly classes: readonly string[];
  readonly role: SceneRole;
  readonly depth: number;
  readonly rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly style: SceneStyle;
  readonly text: string;
  readonly innerText: string;
  readonly d?: string;
  readonly markerStart?: string;
  readonly markerEnd?: string;
  readonly attrs?: Readonly<Record<string, string>>;
}

export interface Scene {
  readonly schema: string;
  readonly slug: string;
  readonly source: string;
  readonly title: string;
  readonly canvas: {
    readonly source: Canvas;
    readonly width: number;
    readonly height: number;
    readonly scale: number;
  };
  readonly body: SceneStyle;
  readonly elements: readonly SceneElement[];
  readonly markers: readonly SceneMarker[];
}

interface SceneMarker {
  readonly id: string | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly refX: number | null;
  readonly refY: number | null;
  readonly orient: string | null;
  readonly units: string | null;
  readonly d: string | null;
  readonly fill: string | null;
}

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : process.argv[index + 1] ?? fallback;
}

/** Parses a CSS px length or a unitless SVG length. */
function px(value: string | undefined): number {
  if (value === undefined) return 0;
  const trimmed = value.trim();
  if (trimmed === '') return 0;
  const match = /^(-?[\d.]+)(?:px)?$/.exec(trimmed);
  if (match === null) return 0;
  const number = Number(match[1]);
  return Number.isFinite(number) ? number : 0;
}

function opacity(value: string | undefined): number {
  if (value === undefined) return 1;
  const number = Number(value);
  return Number.isFinite(number) ? number : 1;
}

function colour(value: string | undefined): string | null {
  if (value === undefined) return null;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === '' || trimmed === 'none') return null;
  if (trimmed === 'transparent') return null;
  const rgba = /^rgba?\(([^)]+)\)$/.exec(trimmed);
  if (rgba !== null) {
    const parts = (rgba[1] ?? '').split(',').map((part) => part.trim());
    const [r, g, b] = parts;
    const alpha = parts[3] === undefined ? 1 : Number(parts[3]);
    if (alpha === 0) return null;
    const hex = (component: string | undefined): string =>
      Math.max(0, Math.min(255, Math.round(Number(component ?? '0')))).toString(16).padStart(2, '0');
    return `#${hex(r)}${hex(g)}${hex(b)}`;
  }
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
  }
  if (/^#[0-9a-f]{6}$/.test(trimmed)) return trimmed;
  return trimmed;
}

function isWhite(value: string | null): boolean {
  return value === '#ffffff' || value === '#fff';
}

function dashOf(value: string | undefined): number[] | null {
  if (value === undefined) return null;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === 'none') return null;
  const numbers = trimmed
    .split(/[\s,]+/)
    .map((part) => Number(part.replace(/px$/, '')))
    .filter((number) => Number.isFinite(number));
  return numbers.length === 0 ? null : numbers;
}

function isOperatorGlyph(text: string): 'add' | 'multiply' | null {
  if (text === '+' || text === '＋') return 'add';
  if (text === '×' || text === '✕' || text === '✖') return 'multiply';
  return null;
}

function isBadgeText(text: string): boolean {
  return /^[\d.,]+[kKmM]?$/.test(text) || /^(shared|routed)$/i.test(text);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function widest(value: string | null): string[] {
  return (value ?? '').split(/\s+/).filter(Boolean);
}

/** Panel depth counts only panels, from geometric containment. Keyed by element index. */
function depths(elements: readonly RawElement[], panels: ReadonlySet<number>): Map<number, number> {
  const boxes = new Map<number, { x: number; y: number; right: number; bottom: number; area: number }>();
  for (const element of elements) {
    const [x, y, width, height] = element.rect;
    boxes.set(element.i, { x, y, right: x + width, bottom: y + height, area: width * height });
  }
  const result = new Map<number, number>();
  for (const element of elements) {
    const box = boxes.get(element.i)!;
    let depth = 0;
    if (box.area > 0) {
      for (const other of panels) {
        if (other === element.i) continue;
        const outer = boxes.get(other);
        if (outer === undefined || outer.area <= box.area) continue;
        if (box.x >= outer.x - 1 && box.y >= outer.y - 1 && box.right <= outer.right + 1 && box.bottom <= outer.bottom + 1) depth += 1;
      }
    }
    result.set(element.i, depth);
  }
  return result;
}

interface Classified {
  readonly role: SceneRole;
  readonly depth: number;
  readonly text?: string;
}

export interface PanelPlan {
  /** Canonical panel element indices. */
  readonly panels: ReadonlySet<number>;
  /** Duplicate element index to canonical element index. */
  readonly merged: ReadonlyMap<number, number>;
  readonly depth: ReadonlyMap<number, number>;
  readonly boxes: ReadonlySet<number>;
  readonly composed: ReadonlyMap<number, readonly string[]>;
  readonly badges: ReadonlyMap<number, string>;
}

export function panelPlan(raw: RawScene): PanelPlan {
  const elements = raw.elements;
  const area = (element: RawElement): number => element.rect[2] * element.rect[3];
  const border = (element: RawElement): number =>
    element.strokeWidth === undefined ? px(element.style.borderWidth) : px(element.strokeWidth);
  const fill = (element: RawElement): string | null =>
    element.fill !== undefined ? colour(element.fill) : colour(element.style.background);
  const contains = (outer: RawElement, inner: RawElement): boolean => {
    const [x, y, width, height] = outer.rect;
    const [ix, iy, iwidth, iheight] = inner.rect;
    const innerArea = iwidth * iheight;
    if (innerArea <= 0 || innerArea >= width * height) return false;
    return ix >= x - 1 && iy >= y - 1 && ix + iwidth <= x + width + 1 && iy + iheight <= y + height + 1;
  };
  const textCandidates = elements.filter(
    (element) =>
      element.innerText !== '' &&
      !['rect', 'circle', 'ellipse', 'path'].includes(element.tag) &&
      !(element.tag === 'text' && (element.innerText.trim() === '+' || element.innerText.trim() === '×' || element.innerText.trim() === '＋')),
  );
  const centreOf = (rect: readonly [number, number, number, number]) => ({ x: rect[0] + rect[2] / 2, y: rect[1] + rect[3] / 2 });
  const insideOf = (point: { x: number; y: number }, rect: readonly [number, number, number, number]): boolean =>
    point.x >= rect[0] - 1 && point.x <= rect[0] + rect[2] + 1 && point.y >= rect[1] - 1 && point.y <= rect[1] + rect[3] + 1;

  // A badge is a small painted shape holding a short numeric label. It is
  // detected before box ownership so it never becomes a box.
  const badges = new Map<number, string>();
  for (const element of elements) {
    if (element.i === 0) continue;
    if (!['rect', 'circle', 'ellipse', 'div'].includes(element.tag)) continue;
    if (element.rect[2] <= 0 || element.rect[2] > 100 || element.rect[3] <= 0 || element.rect[3] > 70) continue;
    const background = fill(element);
    if (background === null || isWhite(background)) continue;
    const inside = textCandidates.filter((text) => insideOf(centreOf(text.rect), element.rect));
    const label = inside.map((text) => (text.innerText || text.text).trim()).find((value) => /^[\d.,]+[kKmM]?$/.test(value) || /^(shared|routed)$/i.test(value));
    if (label === undefined) continue;
    badges.set(element.i, label);
  }

  const boxLike = new Set<number>();
  const composed = new Map<number, string[]>();
  const svgContainers: RawElement[] = [];
  for (const element of elements) {
    if (element.i === 0 || badges.has(element.i)) continue;
    const tag = element.tag;
    const painted = border(element) >= 1.5 || (fill(element) !== null && !isWhite(fill(element)));
    if (!painted) continue;
    if (tag === 'div') {
      if (element.innerText === '' || border(element) < 1.5) continue;
      if (elements.some((other) => other.i !== element.i && border(other) >= 1.5 && contains(element, other))) continue;
      boxLike.add(element.i);
      composed.set(element.i, [element.innerText]);
      continue;
    }
    if (tag !== 'rect' && tag !== 'circle' && tag !== 'ellipse') continue;
    if (area(element) > 120000) continue;
    svgContainers.push(element);
  }

  // Each text belongs to the smallest SVG shape under its centre; a panel that
  // happens to contain the text never wins because it is larger.
  const ownedText = new Map<number, string[]>();
  const badgeRects = [...badges.keys()]
    .map((index) => elements.find((element) => element.i === index))
    .filter((element): element is RawElement => element !== undefined);
  for (const text of textCandidates) {
    const centre = centreOf(text.rect);
    if (badgeRects.some((shape) => insideOf(centre, shape.rect))) continue;
    const fits = svgContainers
      .filter((container) => container.i !== text.i && insideOf(centre, container.rect) && area(text) <= area(container) * 1.05)
      .sort((first, second) => area(first) - area(second) || first.i - second.i);
    const best = fits[0];
    if (best === undefined) continue;
    const list = ownedText.get(best.i) ?? [];
    list.push(text.innerText);
    ownedText.set(best.i, list);
  }
  for (const [container, texts] of ownedText) {
    boxLike.add(container);
    composed.set(container, texts);
  }

  const candidates = new Set<number>();
  for (const element of elements) {
    if (element.i === 0 || boxLike.has(element.i)) continue;
    if (element.tag === 'text' || element.tag === 'g' || element.tag === 'svg') continue;
    const minimum = element.tag === 'path' ? 40000 : 16000;
    if (area(element) < minimum) continue;
    const painted = (fill(element) !== null && !isWhite(fill(element))) || border(element) >= 3;
    if (!painted) continue;
    if (element.tag === 'path' && !(element.d ?? '').includes('Z') && ((element.d ?? '').match(/[MLHVCSQmlhvcsq]/g) ?? []).length < 8) continue;
    const holdsBox = elements.some((other) => boxLike.has(other.i) && contains(element, other));
    if (holdsBox || area(element) >= 100000) candidates.add(element.i);
  }

  const merged = new Map<number, number>();
  const canonical = new Set<number>();
  const ordered = [...candidates].sort((first, second) => first - second);
  const assigned = new Set<number>();
  for (const panel of ordered) {
    if (assigned.has(panel)) continue;
    const anchor = elements.find((element) => element.i === panel)!;
    const group = [panel];
    for (const other of ordered) {
      if (other === panel || assigned.has(other)) continue;
      const candidate = elements.find((element) => element.i === other)!;
      const close =
        Math.abs(anchor.rect[0] - candidate.rect[0]) <= 3 &&
        Math.abs(anchor.rect[1] - candidate.rect[1]) <= 3 &&
        Math.abs(anchor.rect[2] - candidate.rect[2]) <= 3 &&
        Math.abs(anchor.rect[3] - candidate.rect[3]) <= 3;
      if (close) group.push(other);
    }
    for (const member of group) assigned.add(member);
    let best = group[0]!;
    let bestBorder = border(elements.find((element) => element.i === best)!);
    for (const member of group) {
      const candidate = elements.find((element) => element.i === member)!;
      if (border(candidate) > bestBorder) {
        best = member;
        bestBorder = border(candidate);
      }
    }
    canonical.add(best);
    for (const member of group) if (member !== best) merged.set(member, best);
  }
  return { panels: canonical, merged, depth: depths(elements, canonical), boxes: boxLike, composed, badges };
}

export function classifyScene(raw: RawScene, plan: PanelPlan = panelPlan(raw)): Classified[] {
  const elements = raw.elements;
  const border = (element: RawElement): number =>
    element.strokeWidth === undefined ? px(element.style.borderWidth) : px(element.strokeWidth);
  const fill = (element: RawElement): string | null =>
    element.fill !== undefined ? colour(element.fill) : colour(element.style.background);
  const boxes = plan.boxes;
  const composed = plan.composed;

  return elements.map((element) => {
    const panelDepth = plan.depth.get(element.i) ?? 0;
    const [width, height] = [element.rect[2], element.rect[3]];
    const tag = element.tag;
    const text = element.text;
    const glyph = isOperatorGlyph(text);
    if (element.i === 0) return { role: 'canvas', depth: 0 };
    if (tag === 'path') return { role: plan.panels.has(element.i) ? 'panel' : 'path', depth: panelDepth };
    if (tag === 'text') {
      if (glyph !== null && text.length === 1) return { role: 'operator', depth: panelDepth };
      return { role: 'svg-text', depth: panelDepth };
    }
    if (glyph !== null && text.length === 1) {
      const insideBox = [...plan.boxes].some((index) => {
        const box = elements.find((candidate) => candidate.i === index);
        return box !== undefined && box.i !== element.i && containsRect(box.rect, element.rect);
      });
      const square = width > 0 && height > 0 && width / height > 0.6 && width / height < 1.7 && width <= 100;
      if (!insideBox && (border(element) >= 1.5 || square)) return { role: 'operator', depth: panelDepth };
    }
    if (text !== '' && text.length > 1 && px(element.style.fontSize) >= 80) return { role: 'title', depth: panelDepth };
    if (text !== '' && isBadgeText(text) && width > 0 && width <= 120 && height > 0 && height <= 80) {
      const background = fill(element);
      if ((background !== null && !isWhite(background)) || border(element) >= 1.5) return { role: 'badge', depth: panelDepth };
    }
    const badge = plan.badges.get(element.i);
    if (badge !== undefined) return { role: 'badge', depth: panelDepth, text: badge };
    if (boxes.has(element.i)) return { role: 'box', depth: panelDepth, text: (composed.get(element.i) ?? []).join(' ') };
    if (plan.panels.has(element.i)) return { role: 'panel', depth: panelDepth };
    if (plan.merged.has(element.i)) return { role: 'decoration', depth: panelDepth };
    if (['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'].includes(tag)) return { role: 'svg-shape', depth: panelDepth };
    if (text !== '') return { role: 'label', depth: panelDepth };
    return { role: 'decoration', depth: panelDepth };
  });
}

function containsRect(outer: readonly [number, number, number, number], inner: readonly [number, number, number, number]): boolean {
  return (
    inner[0] >= outer[0] - 1 &&
    inner[1] >= outer[1] - 1 &&
    inner[0] + inner[2] <= outer[0] + outer[2] + 1 &&
    inner[1] + inner[3] <= outer[1] + outer[3] + 1
  );
}

export function normalizeScene(slug: string, source: string, raw: RawScene): Scene {
  const scale = CANVAS_WIDTH / raw.canvas.width;
  const plan = panelPlan(raw);
  const classified = classifyScene(raw, plan);
  const elements: SceneElement[] = raw.elements.map((element, index) => {
    const { role, depth } = classified[index]!;
    const composed = classified[index]?.text;
    const [x, y, width, height] = element.rect;
    const style: SceneStyle = {
      fill: element.fill !== undefined ? colour(element.fill) : colour(element.style.background),
      stroke: colour(element.stroke ?? (element.style.borderStyle === 'none' ? undefined : element.style.borderColor)),
      strokeWidth: round((element.strokeWidth === undefined ? px(element.style.borderWidth) : px(element.strokeWidth)) * scale),
      dash: dashOf(element.dash),
      radius: round(px(element.style.radius) * scale),
      color: colour(element.style.color),
      fontSize: px(element.style.fontSize) === 0 ? null : round(px(element.style.fontSize) * scale),
      fontWeight: Number.isFinite(Number(element.style.fontWeight)) ? Number(element.style.fontWeight) : null,
      fontFamily: element.style.fontFamily === '' ? null : element.style.fontFamily,
      lineHeight: (() => {
        const raw = element.style.lineHeight;
        if (raw === 'normal' || raw === '') return null;
        if (/px$/.test(raw)) return round(px(raw) * scale);
        const ratio = Number(raw);
        const fontSize = px(element.style.fontSize);
        return Number.isFinite(ratio) && fontSize > 0 ? round(ratio * fontSize * scale) : null;
      })(),
      letterSpacing: round(px(element.style.letterSpacing) * scale),
      textAlign: element.style.textAlign,
      opacity: opacity(element.style.opacity),
      zIndex: Number.isFinite(Number(element.style.zIndex)) ? Number(element.style.zIndex) : null,
    };
    const record: SceneElement = {
      i: element.i,
      parent: element.parent,
      tag: element.tag,
      id: element.id,
      classes: widest(element.cls),
      role,
      depth,
      rect: { x: round(x * scale), y: round(y * scale), width: round(width * scale), height: round(height * scale) },
      style,
      text: composed ?? element.text,
      innerText: element.innerText,
      ...(element.d === undefined ? {} : { d: element.d }),
      ...(element.markerStart === undefined || element.markerStart === '' || element.markerStart === 'none' ? {} : { markerStart: element.markerStart }),
      ...(element.markerEnd === undefined || element.markerEnd === '' || element.markerEnd === 'none' ? {} : { markerEnd: element.markerEnd }),
      ...(element.attrs === undefined || Object.keys(element.attrs).length === 0 ? {} : { attrs: element.attrs }),
    };
    return record;
  });
  // A div fill and an SVG border can draw the same panel; union their paint.
  for (const [member, canonical] of plan.merged) {
    const duplicate = elements[member];
    const target = elements[canonical];
    if (duplicate === undefined || target === undefined || member === canonical) continue;
    elements[canonical] = {
      ...target,
      style: {
        ...target.style,
        fill: target.style.fill ?? duplicate.style.fill,
        stroke: target.style.stroke ?? duplicate.style.stroke,
        strokeWidth: Math.max(target.style.strokeWidth, duplicate.style.strokeWidth),
        dash: target.style.dash ?? duplicate.style.dash,
        radius: Math.max(target.style.radius, duplicate.style.radius),
      },
    };
  }
  return {
    schema: SCHEMA,
    slug,
    source,
    title: raw.title,
    canvas: {
      source: raw.canvas,
      width: CANVAS_WIDTH,
      height: round(raw.canvas.height * scale),
      scale: round(scale * 10000) / 10000,
    },
    body: {
      fill: colour(raw.body.background),
      stroke: null,
      strokeWidth: 0,
      dash: null,
      radius: 0,
      color: colour(raw.body.color),
      fontSize: px(raw.body.fontSize),
      fontWeight: null,
      fontFamily: raw.body.fontFamily,
      lineHeight: null,
      letterSpacing: 0,
      textAlign: 'start',
      opacity: 1,
      zIndex: null,
    },
    elements,
    markers: raw.markers.map((marker) => ({
      id: marker.id,
      width: marker.markerWidth === null ? null : Number(marker.markerWidth),
      height: marker.markerHeight === null ? null : Number(marker.markerHeight),
      refX: marker.refX === null ? null : Number(marker.refX),
      refY: marker.refY === null ? null : Number(marker.refY),
      orient: marker.orient,
      units: marker.units,
      d: marker.d,
      fill: colour(marker.fill ?? undefined),
    })),
  };
}


/** Drops per-element defaults that the scene body already states. */
function compactScene(scene: Scene): unknown {
  const redundant = new Set([
    'd', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'marker-start', 'marker-end',
    'x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2', 'points',
    'font-size', 'font-weight', 'font-family',
  ]);
  return {
    ...scene,
    elements: scene.elements.map((element) => {
      const { fontFamily: _fontFamily, ...style } = element.style;
      const attrs = element.attrs === undefined
        ? undefined
        : Object.fromEntries(Object.entries(element.attrs).filter(([key]) => !redundant.has(key)));
      return {
        ...element,
        style,
        ...(element.text === '' ? { text: undefined } : {}),
        ...(attrs === undefined || Object.keys(attrs).length === 0 ? { attrs: undefined } : { attrs }),
      };
    }),
  };
}

const corpus = corpusRoot(option, PACKAGE);
const censusPath = resolve(PACKAGE, option('--census', DEFAULT_CENSUS));
const output = resolve(PACKAGE, option('--output', DEFAULT_OUTPUT));
const artifacts = resolve(PACKAGE, option('--artifacts', DEFAULT_ARTIFACTS));
const selected = option('--samples', '').split(',').filter(Boolean);
const write = process.argv.includes('--write') || selected.length === 0;
const census = JSON.parse(readFileSync(censusPath, 'utf8')) as Census;
const rows = selected.length === 0 ? census.rows : census.rows.filter((row) => selected.includes(row.slug));
if (rows.length === 0) throw new Error('no census rows selected');
for (const row of rows) {
  if (!existsSync(join(corpus, row.referenceHtml))) throw new Error(`missing reference HTML: ${row.referenceHtml}`);
}

mkdirSync(artifacts, { recursive: true });
const samples = rows.map((row) => ({
  slug: row.slug,
  html: join(corpus, row.referenceHtml),
  canvas: row.canvas,
  output: join(artifacts, row.slug),
}));
const pending = samples.filter((sample) => !existsSync(join(sample.output, 'raw.json')));
if (pending.length > 0) {
  const browserSource = readFileSync(join(HERE, 'corpus-scene-browser.mjs'), 'utf8');
  const config = {
    taskSpace: 'corpus-scene',
    viewport: { width: CANVAS_WIDTH, height: Math.max(2400, ...samples.map((sample) => sample.canvas.height)) },
    samples: pending,
  };
  const browser = spawnSync('ego-browser', ['nodejs'], {
    cwd: PACKAGE,
    input: `const CONFIG = ${JSON.stringify(config)};\n${browserSource}`,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const browserOutput = `${browser.stdout ?? ''}${browser.stderr ?? ''}`;
  if (browser.stdout) process.stdout.write(browser.stdout);
  if (browser.stderr) process.stderr.write(browser.stderr);
  if (browser.error) throw browser.error;
  const taskSpaceId = Number(/"taskSpaceId":(\d+)/.exec(browserOutput)?.[1]);
  if (browser.status !== 0 || !Number.isInteger(taskSpaceId)) throw new Error(`ego-browser exited ${browser.status}`);
  const finished = spawnSync('ego-browser', ['nodejs'], {
    cwd: PACKAGE,
    input: `const task = await taskSpace(${taskSpaceId}); await task.finish({ keep: [] }); console.log({ finished: ${taskSpaceId} });`,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  if (finished.stdout) process.stdout.write(finished.stdout);
  if (finished.stderr) process.stderr.write(finished.stderr);
  if (finished.status !== 0) throw new Error(`failed to finish TaskSpace ${taskSpaceId}`);
}

mkdirSync(output, { recursive: true });
const index: { slug: string; elements: number; panels: number; paths: number; height: number; bytes: number }[] = [];
for (const sample of samples) {
  const rawPath = join(sample.output, 'raw.json');
  if (!existsSync(rawPath)) throw new Error(`missing raw scene: ${rawPath}`);
  const raw = JSON.parse(readFileSync(rawPath, 'utf8')) as RawScene;
  const scene = normalizeScene(sample.slug, relative(corpus, join(corpus, rows.find((row) => row.slug === sample.slug)!.referenceHtml)), raw);
  const body = `${JSON.stringify(compactScene(scene), (_key, value) => (value === null ? undefined : value))}\n`;
  const destination = join(output, `${sample.slug}.json`);
  writeFileSync(destination, body);
  index.push({
    slug: sample.slug,
    elements: scene.elements.length,
    panels: scene.elements.filter((element) => element.role === 'panel').length,
    paths: scene.elements.filter((element) => element.role === 'path').length,
    height: scene.canvas.height,
    bytes: Buffer.byteLength(body),
  });
}
if (write) {
  writeFileSync(join(output, 'index.json'), `${JSON.stringify({ schema: SCHEMA, count: index.length, rows: index }, null, 2)}\n`);
}
const bytes = index.reduce((sum, row) => sum + row.bytes, 0);
console.log(JSON.stringify({ output: relative(PACKAGE, output), count: index.length, bytes, meanBytes: Math.round(bytes / index.length), elements: index.reduce((sum, row) => sum + row.elements, 0) }, null, 2));
