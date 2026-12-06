// Structural fidelity features. One vocabulary, computed from two independent
// artifacts: the scene oracle (raw DOM/SVG measurement) and the package's
// placed diagram (semantic document through layoutDiagram).
//
// Every feature is a multiset of items per slug so precision and recall can be
// counted without pairing items across a document. The families are the nine
// the corpus run measures: nesting, repeat, residual, side input, detail body,
// MoE arity, note lane, cross-row connection, and operator ownership.

import type { DiagramDoc, PlacedDiagram, PlacedNode, Rect } from '../src/index.ts';

export const FEATURE_FAMILIES = [
  'nesting',
  'repeat',
  'residual',
  'side',
  'body',
  'moe',
  'note',
  'crossrow',
  'operator',
] as const;

export type FeatureFamily = (typeof FEATURE_FAMILIES)[number];

export type BodyKind =
  | 'swiglu'
  | 'moe'
  | 'attention'
  | 'linear-attention'
  | 'mamba'
  | 'hyper'
  | 'conv'
  | 'other';

export type OperatorOwner = 'residual' | 'moe' | 'swiglu' | 'side' | 'other';

export interface FeatureRecord {
  readonly panels: readonly { readonly tier: number }[];
  readonly repeat: { readonly counts: readonly number[]; readonly braces: number };
  readonly residuals: number;
  readonly sides: { readonly count: number; readonly labels: readonly string[] };
  readonly bodies: readonly BodyKind[];
  readonly moe: readonly { readonly shared: number | null; readonly routed: number | null; readonly experts: number }[];
  readonly notes: readonly { readonly lane: string; readonly text: string }[];
  readonly crossRow: number;
  readonly operators: readonly { readonly op: 'add' | 'multiply'; readonly owner: OperatorOwner }[];
}

export interface FamilyScore {
  readonly family: FeatureFamily;
  readonly precision: number;
  readonly recall: number;
  readonly f1: number;
  readonly truePositive: number;
  readonly falsePositive: number;
  readonly falseNegative: number;
  readonly exact: number;
}

export function emptyRecord(): FeatureRecord {
  return {
    panels: [],
    repeat: { counts: [], braces: 0 },
    residuals: 0,
    sides: { count: 0, labels: [] },
    bodies: [],
    moe: [],
    notes: [],
    crossRow: 0,
    operators: [],
  };
}

// ---------------------------------------------------------------------------
// Scene side
// ---------------------------------------------------------------------------

export interface SceneElement {
  readonly i: number;
  readonly parent: number | null;
  readonly tag: string;
  readonly id: string | null;
  readonly classes: readonly string[];
  readonly role: string;
  readonly depth: number;
  readonly rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly style: {
    readonly fill: string | null;
    readonly stroke: string | null;
    readonly strokeWidth: number;
    readonly dash: readonly number[] | null;
    readonly radius: number;
    readonly color: string | null;
    readonly fontSize: number | null;
    readonly fontWeight: number | null;
    readonly lineHeight: number | null;
    readonly opacity: number;
  };
  readonly text: string;
  readonly innerText: string;
  readonly d?: string;
  readonly markerStart?: string;
  readonly markerEnd?: string;
}

export interface SceneLike {
  readonly slug: string;
  readonly canvas: { readonly width: number; readonly height: number };
  readonly elements: readonly SceneElement[];
}

interface Box extends Rect {
  readonly element: SceneElement;
  readonly text: string;
  readonly centre: { readonly x: number; readonly y: number };
}

function rectOf(element: SceneElement): Rect {
  return { x: element.rect.x, y: element.rect.y, width: element.rect.width, height: element.rect.height };
}

export function centreOf(rect: Rect): { x: number; y: number } {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

export function containsRect(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x - 1 &&
    inner.y >= outer.y - 1 &&
    inner.x + inner.width <= outer.x + outer.width + 1 &&
    inner.y + inner.height <= outer.y + outer.height + 1
  );
}

export function pointInRect(point: { x: number; y: number }, rect: Rect): boolean {
  return point.x >= rect.x - 1 && point.x <= rect.x + rect.width + 1 && point.y >= rect.y - 1 && point.y <= rect.y + rect.height + 1;
}

function area(rect: Rect): number {
  return Math.max(0, rect.width) * Math.max(0, rect.height);
}

/** Densest 20px bin of box centres, restricted to a window when one is given. */
export function mainAxis(boxes: readonly Box[], within?: number): number {
  if (boxes.length === 0) return within ?? 1000;
  const bins = new Map<number, number[]>();
  for (const box of boxes) {
    if (box.width > 700) continue;
    if (within !== undefined && Math.abs(box.centre.x - within) > 240) continue;
    const bin = Math.round(box.centre.x / 20) * 20;
    const list = bins.get(bin) ?? [];
    list.push(box.centre.x);
    bins.set(bin, list);
  }
  let best: number[] = [];
  for (const list of bins.values()) if (list.length > best.length) best = list;
  if (best.length === 0) return within ?? 1000;
  return best.reduce((sum, value) => sum + value, 0) / best.length;
}

/**
 * Main-column axis. The title sits over the main column in every reference, so
 * it is the first anchor; a long vertical wire is the second; the densest box
 * column is the last. Detail-band boxes are denser than the main stack in some
 * references, so a bare density vote is not enough.
 */
export function mainAxisOfScene(scene: SceneLike, boxes: readonly Box[]): number {
  const titles = scene.elements.filter((element) => element.role === 'title').map(rectOf);
  if (titles.length > 0) {
    const left = Math.min(...titles.map((rect) => rect.x));
    const right = Math.max(...titles.map((rect) => rect.x + rect.width));
    const centre = (left + right) / 2;
    if (centre > 0 && centre < scene.canvas.width) return mainAxis(boxes, centre);
  }
  const verticals = scene.elements.filter(
    (element) => element.tag === 'path' && element.d !== undefined && element.rect.width <= 4 && element.rect.height >= 80,
  );
  if (verticals.length >= 3) {
    const bins = new Map<number, { height: number; x: number[] }>();
    for (const element of verticals) {
      const x = element.rect.x + element.rect.width / 2;
      const bin = Math.round(x / 20) * 20;
      const entry = bins.get(bin) ?? { height: 0, x: [] };
      entry.height += element.rect.height;
      entry.x.push(x);
      bins.set(bin, entry);
    }
    let best: { height: number; x: number[] } | null = null;
    for (const entry of bins.values()) if (best === null || entry.height > best.height) best = entry;
    if (best !== null) {
      const mean = best.x.reduce((sum, value) => sum + value, 0) / best.x.length;
      return mainAxis(boxes, mean);
    }
  }
  return mainAxis(boxes);
}

export function panelRectsOfScene(scene: SceneLike): readonly Rect[] {
  return scene.elements.filter((element) => element.role === 'panel').map(rectOf);
}

export function tierOf(rect: Rect, panels: readonly Rect[]): number {
  let depth = 0;
  for (const panel of panels) {
    if (panel === rect) continue;
    if (area(panel) <= area(rect)) continue;
    if (containsRect(panel, rect)) depth += 1;
  }
  return depth + 1;
}

const COUNT_LABEL = /^(\d[\d,]*)\s*[×x]$|^[×x]\s*(\d[\d,]*)$/i;

export function repeatCount(text: string): number | null {
  const match = COUNT_LABEL.exec(text.trim());
  if (match === null) return null;
  const value = Number((match[1] ?? match[2] ?? '').replaceAll(',', ''));
  return Number.isFinite(value) ? value : null;
}

function isBraceText(text: string): boolean {
  return text === '}' || text === '{' || text === ')' || text === '(';
}

interface Operator {
  readonly op: 'add' | 'multiply';
  readonly rect: Rect;
}

interface PathSegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** Splits an SVG path into straight segments; curves become their endpoints. */
export function pathSegments(d: string): PathSegment[] {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  const segments: PathSegment[] = [];
  let index = 0;
  let command = '';
  let relative = false;
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  const number = (): number => Number(tokens[index++] ?? '0');
  const isCommand = (token: string | undefined): boolean => token !== undefined && /^[a-zA-Z]$/.test(token);
  while (index < tokens.length) {
    if (isCommand(tokens[index])) {
      const token = tokens[index++]!;
      command = token.toUpperCase();
      relative = token === token.toLowerCase();
    }
    if (index >= tokens.length) break;
    const dx = relative ? x : 0;
    const dy = relative ? y : 0;
    switch (command) {
      case 'M': {
        x = number() + dx;
        y = number() + dy;
        startX = x;
        startY = y;
        command = 'L';
        break;
      }
      case 'L': {
        const nx = number() + dx;
        const ny = number() + dy;
        segments.push({ x1: x, y1: y, x2: nx, y2: ny });
        x = nx;
        y = ny;
        break;
      }
      case 'H': {
        const nx = number() + dx;
        segments.push({ x1: x, y1: y, x2: nx, y2: y });
        x = nx;
        break;
      }
      case 'V': {
        const ny = number() + dy;
        segments.push({ x1: x, y1: y, x2: x, y2: ny });
        y = ny;
        break;
      }
      case 'C': {
        number();
        number();
        number();
        number();
        const nx = number() + dx;
        const ny = number() + dy;
        segments.push({ x1: x, y1: y, x2: nx, y2: ny });
        x = nx;
        y = ny;
        break;
      }
      case 'Q': {
        number();
        number();
        const nx = number() + dx;
        const ny = number() + dy;
        segments.push({ x1: x, y1: y, x2: nx, y2: ny });
        x = nx;
        y = ny;
        break;
      }
      case 'Z': {
        segments.push({ x1: x, y1: y, x2: startX, y2: startY });
        x = startX;
        y = startY;
        break;
      }
      default:
        index += 1;
        break;
    }
  }
  return segments;
}

function classifyGlyph(segments: readonly PathSegment[]): 'add' | 'multiply' | null {
  const straight = segments.filter((segment) => Math.hypot(segment.x2 - segment.x1, segment.y2 - segment.y1) > 1);
  if (straight.length === 0) return null;
  let axis = 0;
  let diagonal = 0;
  for (const segment of straight) {
    const dx = Math.abs(segment.x2 - segment.x1);
    const dy = Math.abs(segment.y2 - segment.y1);
    if (dx <= Math.max(2, dy * 0.2) || dy <= Math.max(2, dx * 0.2)) axis += 1;
    else diagonal += 1;
  }
  if (diagonal >= 2) return 'multiply';
  if (axis >= 2) return 'add';
  return null;
}

/** Circles with a plus or cross glyph inside are SVG-drawn operators. */
function svgOperators(scene: SceneLike): Operator[] {
  const circles = scene.elements.filter(
    (element) =>
      (element.tag === 'circle' || element.tag === 'ellipse') &&
      element.role === 'svg-shape' &&
      element.rect.width >= 18 &&
      element.rect.width <= 90 &&
      Math.abs(element.rect.width - element.rect.height) <= 6,
  );
  const out: Operator[] = [];
  for (const circle of circles) {
    const centre = centreOf(rectOf(circle));
    const inside = scene.elements.filter((element) => {
      if (element.i === circle.i) return false;
      const box = rectOf(element);
      if (area(box) > area(rectOf(circle)) * 0.9 || area(box) <= 0) return false;
      const glyphCentre = centreOf(box);
      return Math.hypot(glyphCentre.x - centre.x, glyphCentre.y - centre.y) <= circle.rect.width * 0.5;
    });
    const glyph = inside.find((element) => element.tag === 'path' && element.d !== undefined);
    if (glyph?.d !== undefined) {
      const op = classifyGlyph(pathSegments(glyph.d));
      if (op !== null) out.push({ op, rect: rectOf(circle) });
      continue;
    }
    const text = inside.find((element) => (element.text || element.innerText).trim() === '+' || (element.text || element.innerText).trim() === '×');
    if (text !== undefined) {
      out.push({ op: (text.text || text.innerText).trim() === '+' ? 'add' : 'multiply', rect: rectOf(circle) });
    }
  }
  return out;
}

function textOperators(scene: SceneLike): Operator[] {
  return scene.elements
    .filter((element) => element.role === 'operator' && element.tag !== 'text')
    .map((element) => ({
      op: element.text === '+' || element.text === '＋' ? ('add' as const) : ('multiply' as const),
      rect: rectOf(element),
    }));
}

function boxesOfScene(scene: SceneLike): Box[] {
  return scene.elements
    .filter((element) => element.role === 'box')
    .map((element) => {
      const rect = rectOf(element);
      return { ...rect, element, text: element.text || element.innerText, centre: centreOf(rect) };
    });
}

function panelTexts(scene: SceneLike, panel: Rect): string[] {
  return scene.elements
    .filter((element) => ['box', 'label', 'svg-text', 'badge', 'title'].includes(element.role))
    .filter((element) => containsRect(panel, rectOf(element)))
    .sort((first, second) => first.rect.y - second.rect.y || first.rect.x - second.rect.x)
    .map((element) => element.text || element.innerText)
    .filter((text) => text !== '');
}

export interface ScenePanel extends Rect {
  readonly tier: number;
  readonly texts: readonly string[];
  readonly boxes: readonly Box[];
  readonly operators: readonly Operator[];
  readonly badges: readonly string[];
  readonly isDetail: boolean;
}

function scenePanels(scene: SceneLike, axis: number, boxes: readonly Box[], operators: readonly Operator[]): ScenePanel[] {
  const panels = scene.elements.filter((element) => element.role === 'panel').map(rectOf);
  return panels.map((rect) => {
    const texts = panelTexts(scene, rect);
    const inside = boxes.filter((box) => containsRect(rect, box));
    const ops = operators.filter((operator) => containsRect(rect, operator.rect));
    const badges = scene.elements
      .filter((element) => element.role === 'badge' && containsRect(rect, rectOf(element)))
      .map((element) => element.text);
    return {
      ...rect,
      tier: tierOf(rect, panels),
      texts,
      boxes: inside,
      operators: ops,
      badges,
      isDetail: Math.abs(centreOf(rect).x - axis) > 260,
    };
  });
}

const BODY_WORDS: Readonly<Record<BodyKind, readonly RegExp[]>> = {
  moe: [/router/i, /expert/i, /shared/i, /routed/i, /mixture[- ]of[- ]experts/i],
  swiglu: [/swiglu/i, /silu/i, /gate/i, /activation/i, /up[- ]projection/i, /down[- ]projection/i],
  hyper: [/hyper[- ]?connection/i, /\bmhc\b/i, /\bhc\b/i],
  mamba: [/mamba/i, /\bssm\b/i, /state[- ]space/i, /selective scan/i],
  'linear-attention': [/linear[- ]attention/i, /linear[- ]attn/i, /lightning attention/i, /gated delta/i, /delta rule/i],
  attention: [/\bq\b/i, /\bk\b/i, /\bv\b/i, /softmax/i, /attention/i, /query/i, /key/i, /value/i],
  conv: [/conv/i],
  other: [],
};

/** Classifies one panel's drawing. A body needs at least two part boxes. */
export function classifyBody(panel: ScenePanel): BodyKind | null {
  if (panel.boxes.length < 2) {
    if (panel.badges.length >= 2 && panel.badges.length <= 12) return 'moe';
    return null;
  }
  const text = panel.texts.join(' ');
  const has = (kind: BodyKind): boolean => BODY_WORDS[kind].some((pattern) => pattern.test(text));
  const multiply = panel.operators.some((operator) => operator.op === 'multiply');
  const badgeArity = panel.badges.length >= 2 && panel.badges.length <= 12;
  if (has('moe') && (badgeArity || (/\brouter\b/i.test(text) && panel.boxes.some((box) => /expert|feed forward/i.test(box.text))))) return 'moe';
  if (multiply && (has('swiglu') || has('moe') === false)) return 'swiglu';
  if (has('hyper') && panel.boxes.length >= 4) return 'hyper';
  if (has('mamba')) return 'mamba';
  if (has('linear-attention')) return 'linear-attention';
  if (has('attention') && /\b(q|k|v)\b|softmax|query|key|value/i.test(text)) return 'attention';
  if (has('conv')) return 'conv';
  return null;
}

function badgeNumber(text: string): number | null {
  const match = /(\d[\d,]*)\s*([kKmM]?)/.exec(text.replaceAll(' ', ''));
  if (match === null) return null;
  const value = Number((match[1] ?? '').replaceAll(',', ''));
  if (!Number.isFinite(value)) return null;
  const suffix = (match[2] ?? '').toLowerCase();
  return suffix === 'k' ? value * 1000 : suffix === 'm' ? value * 1_000_000 : value;
}

function moeArity(panel: ScenePanel): { shared: number | null; routed: number | null; experts: number } {
  const badges = panel.badges.map(badgeNumber).filter((value): value is number => value !== null);
  const prose = panel.texts.join(' ');
  const proseShared = /(\d[\d,]*)\s*\(?\s*shared/i.exec(prose);
  const proseRouted = /(\d[\d,]*)\s*(?:routed\s+)?experts?/i.exec(prose);
  const sharedText = panel.texts.find((text) => /shared/i.test(text));
  const routedText = panel.texts.find((text) => /routed/i.test(text));
  const shared = sharedText === undefined ? (badges.length > 0 ? badges[0]! : null) : (badgeNumber(sharedText.replace(/shared/i, '')) ?? (badges[0] ?? null));
  const routed = routedText === undefined ? (badges.length > 1 ? badges.at(-1)! : null) : (badgeNumber(routedText.replace(/routed/i, '')) ?? (badges.at(-1) ?? null));
  const experts = Math.max(panel.boxes.filter((box) => /expert|feed forward/i.test(box.text)).length, badges.length);
  return {
    shared: shared ?? (proseShared === null ? null : Number((proseShared[1] ?? '').replaceAll(',', ''))),
    routed: routed ?? (proseRouted === null ? null : Number((proseRouted[1] ?? '').replaceAll(',', ''))),
    experts,
  };
}

function ownerOf(operator: Operator, panels: readonly ScenePanel[], bodies: ReadonlyMap<Rect, BodyKind>, axis: number, sides: readonly Box[]): OperatorOwner {
  const centre = centreOf(operator.rect);
  const candidates = panels.filter((panel) => containsRect(panel, operator.rect)).sort((first, second) => area(first) - area(second));
  for (const panel of candidates) {
    const kind = bodies.get(panel);
    if (kind === 'moe' || kind === 'swiglu') return kind;
  }
  if (sides.some((side) => containsRect(side, operator.rect))) return 'side';
  if (Math.abs(centre.x - axis) <= 220) return 'residual';
  return 'other';
}

export function rectDistance(first: Rect, second: Rect): number {
  const dx = Math.max(first.x - (second.x + second.width), second.x - (first.x + first.width), 0);
  const dy = Math.max(first.y - (second.y + second.height), second.y - (first.y + first.height), 0);
  return Math.hypot(dx, dy);
}

function noteLane(rect: Rect, panels: readonly ScenePanel[], axis: number): string {
  const centre = centreOf(rect);
  const inside = panels.filter((panel) => pointInRect(centre, panel)).sort((first, second) => area(first) - area(second))[0];
  if (inside !== undefined) return inside.isDetail ? 'detail' : 'inside';
  if (panels.length === 0) return centre.x < axis ? 'left' : 'right';
  const top = Math.min(...panels.map((panel) => panel.y));
  const bottom = Math.max(...panels.map((panel) => panel.y + panel.height));
  const left = Math.min(...panels.map((panel) => panel.x));
  const right = Math.max(...panels.map((panel) => panel.x + panel.width));
  if (rect.y + rect.height <= top) return 'header';
  if (rect.y >= bottom) return 'footer';
  if (rect.x + rect.width <= left) return 'left';
  if (rect.x >= right) return 'right';
  return centre.x < axis ? 'left' : 'right';
}

interface NoteFragment {
  readonly rect: Rect;
  readonly text: string;
  readonly fontSize: number;
}

/** Groups stacked text lines into one note, the unit the document model uses. */
function clusterNotes(fragments: readonly NoteFragment[]): { rect: Rect; text: string }[] {
  const sorted = [...fragments].sort((first, second) => first.rect.y - second.rect.y || first.rect.x - second.rect.x);
  const groups: NoteFragment[][] = [];
  for (const fragment of sorted) {
    let placed = false;
    for (const group of groups) {
      const rects = group.map((entry) => entry.rect);
      const left = Math.min(...rects.map((rect) => rect.x));
      const right = Math.max(...rects.map((rect) => rect.x + rect.width));
      const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
      const overlapX = Math.min(right, fragment.rect.x + fragment.rect.width) - Math.max(left, fragment.rect.x);
      const narrower = Math.min(right - left, fragment.rect.width);
      const gap = fragment.rect.y - bottom;
      const lineHeight = Math.max(12, ...group.map((entry) => entry.fontSize)) * 1.6;
      const verticalOverlap = Math.min(bottom, fragment.rect.y + fragment.rect.height) - Math.max(Math.min(...rects.map((rect) => rect.y)), fragment.rect.y);
      const horizontalGap = Math.max(left - (fragment.rect.x + fragment.rect.width), fragment.rect.x - right, 0);
      const sameLine = verticalOverlap >= Math.min(bottom - Math.min(...rects.map((rect) => rect.y)), fragment.rect.height) * 0.4 && horizontalGap <= lineHeight;
      if (sameLine || (overlapX >= narrower * 0.4 && gap >= -6 && gap <= lineHeight)) {
        group.push(fragment);
        placed = true;
        break;
      }
    }
    if (!placed) groups.push([fragment]);
  }
  return groups.map((group) => {
    const left = Math.min(...group.map((entry) => entry.rect.x));
    const top = Math.min(...group.map((entry) => entry.rect.y));
    const right = Math.max(...group.map((entry) => entry.rect.x + entry.rect.width));
    const bottom = Math.max(...group.map((entry) => entry.rect.y + entry.rect.height));
    return { rect: { x: left, y: top, width: right - left, height: bottom - top }, text: group.map((entry) => entry.text).join(' ') };
  });
}

/** All boxes that are boxes are not notes; this is the note text set. */
function sceneNotes(scene: SceneLike, panels: readonly ScenePanel[], boxes: readonly Box[], axis: number, repeatRects: readonly Rect[]): { lane: string; text: string }[] {
  const fragments: NoteFragment[] = [];
  for (const element of scene.elements) {
    if (element.role !== 'label' && element.role !== 'svg-text') continue;
    const text = (element.text ?? '').trim();
    if (text === '' || isBraceText(text) || repeatCount(text) !== null) continue;
    if (element.style.fontSize !== null && element.style.fontSize >= 80) continue;
    const rect = rectOf(element);
    if (boxes.some((box) => containsRect(box, rect))) continue;
    if (repeatRects.some((repeat) => containsRect(repeat, rect))) continue;
    fragments.push({ rect, text, fontSize: element.style.fontSize ?? 30 });
  }
  return clusterNotes(fragments).map((group) => ({ lane: noteLane(group.rect, panels, axis), text: group.text }));
}

/** Wires whose endpoints land on main-column boxes two or more rows apart. */
function crossRowOfScene(scene: SceneLike, mainBoxes: readonly Box[], operators: readonly Operator[]): number {
  if (mainBoxes.length < 3) return 0;
  const rows = [...mainBoxes].sort((first, second) => first.y - second.y);
  const rowOf = (point: { x: number; y: number }): number | null => {
    let bestIndex: number | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let index = 0; index < rows.length; index += 1) {
      const box = rows[index]!;
      const dx = Math.max(box.x - point.x, 0, point.x - (box.x + box.width));
      const dy = Math.max(box.y - point.y, 0, point.y - (box.y + box.height));
      const distance = Math.hypot(dx, dy);
      if (distance <= 40 && distance < bestDistance) {
        bestIndex = index;
        bestDistance = distance;
      }
    }
    return bestIndex;
  };
  let count = 0;
  for (const element of scene.elements) {
    if (element.tag !== 'path' || element.d === undefined) continue;
    if (element.markerEnd === undefined && element.markerStart === undefined) continue;
    const segments = pathSegments(element.d);
    if (segments.length === 0) continue;
    if (operators.some((operator) => operator.op === 'add' && rectDistance(rectOf(element), operator.rect) <= 10)) continue;
    const first = segments[0]!;
    const last = segments.at(-1)!;
    const from = rowOf({ x: first.x1, y: first.y1 });
    const to = rowOf({ x: last.x2, y: last.y2 });
    if (from === null || to === null) continue;
    if (Math.abs(from - to) > 1) count += 1;
  }
  return count;
}

export function sceneFeatures(scene: SceneLike): FeatureRecord {
  const boxes = boxesOfScene(scene);
  const axis = mainAxisOfScene(scene, boxes);
  const operators = [...textOperators(scene), ...svgOperators(scene)];
  const panels = scenePanels(scene, axis, boxes, operators);

  // Body: keep the innermost matching panel so a group frame never duplicates a body.
  const bodies = new Map<Rect, BodyKind>();
  const ordered = [...panels].sort((first, second) => area(first) - area(second));
  const claimed: ScenePanel[] = [];
  for (const panel of ordered) {
    if (!panel.isDetail) continue;
    const kind = classifyBody(panel);
    if (kind === null) continue;
    if (claimed.some((other) => containsRect(other, panel))) continue;
    bodies.set(panel, kind);
    claimed.push(panel);
  }

  const sideCandidates = boxes.filter((box) => {
    if (Math.abs(box.centre.x - axis) <= 120) return false;
    if (box.width > 340) return false;
    if (box.text.length > 90) return false;
    if (panels.some((panel) => panel.isDetail && containsRect(panel, box))) return false;
    if (panels.some((panel) => bodies.has(panel) && containsRect(panel, box))) return false;
    return boxes.some((main) => Math.abs(main.centre.x - axis) <= 170 && box.y < main.y + main.height && box.y + box.height > main.y);
  });
  // A column is three or more boxes sharing an x centre; it is a second column, not a side input.
  const sideBoxes = sideCandidates.filter((box) => sideCandidates.filter((other) => Math.abs(other.centre.x - box.centre.x) <= 24).length < 5);

  const repeatLabels = scene.elements.filter((element) => element.role === 'label' || element.role === 'svg-text');
  const countCandidates = repeatLabels
    .map((element) => ({ value: repeatCount(element.innerText || element.text), rect: rectOf(element) }))
    .filter((entry): entry is { value: number; rect: Rect } => entry.value !== null)
    .sort((first, second) => area(second.rect) - area(first.rect) || first.value - second.value);
  const countRects: { value: number; rect: Rect }[] = [];
  for (const candidate of countCandidates) {
    if (countRects.some((accepted) => containsRect(accepted.rect, candidate.rect))) continue;
    countRects.push(candidate);
  }
  const countLabels = countRects.map((entry) => entry.value);
  const repeatRects: Rect[] = countRects.map((entry) => entry.rect);
  for (const element of repeatLabels) {
    const text = (element.text ?? '').trim();
    if (text !== '×' && text !== 'x' && text !== 'X') continue;
    if (repeatCount(element.innerText || '') !== null) continue;
    const centre = centreOf(rectOf(element));
    let best: { value: number; distance: number; rect: Rect } | null = null;
    for (const other of repeatLabels) {
      if (other.i === element.i) continue;
      const numeric = /^(\d[\d,]*)$/.exec((other.innerText || other.text).trim());
      const value = numeric === null ? null : Number((numeric[1] ?? '').replaceAll(',', ''));
      if (value === null || !Number.isFinite(value)) continue;
      const otherCentre = centreOf(rectOf(other));
      const distance = Math.hypot(otherCentre.x - centre.x, otherCentre.y - centre.y);
      if (distance <= 160 && (best === null || distance < best.distance)) best = { value, distance, rect: rectOf(other) };
    }
    if (best !== null) {
      countLabels.push(best.value);
      repeatRects.push(rectOf(element), best.rect);
    }
  }
  const braceTexts = scene.elements.filter((element) => isBraceText((element.text || element.innerText).trim())).length;
  const bracePaths = scene.elements.filter((element) => {
    if (element.tag !== 'path' || element.d === undefined) return false;
    if (element.markerEnd !== undefined || element.markerStart !== undefined) return false;
    const rect = rectOf(element);
    if (rect.width > 90 || rect.height < 60 || rect.height > 320) return false;
    return /[Cc]/.test(element.d);
  }).length;

  const mainBoxes = boxes.filter((box) => Math.abs(box.centre.x - axis) <= 260);
  const residuals = operators.filter((operator) => ownerOf(operator, panels, bodies, axis, sideBoxes) === 'residual').length;

  const notes = sceneNotes(scene, panels, boxes, axis, repeatRects);
  const moe = [...bodies.entries()].filter(([, kind]) => kind === 'moe').map(([rect]) => {
    const panel = panels.find((candidate) => candidate.x === rect.x && candidate.y === rect.y && candidate.width === rect.width);
    return panel === undefined ? { shared: null, routed: null, experts: 0 } : moeArity(panel);
  });

  return {
    panels: panels.map((panel) => ({ tier: panel.tier })),
    repeat: { counts: countLabels.sort((first, second) => first - second), braces: Math.max(braceTexts, bracePaths) },
    residuals,
    sides: { count: sideBoxes.length, labels: sideBoxes.map((box) => box.text).sort() },
    bodies: [...bodies.values()].sort(),
    moe: moe.sort((first, second) => (first.shared ?? 0) - (second.shared ?? 0) || (first.routed ?? 0) - (second.routed ?? 0)),
    notes: notes.sort((first, second) => first.lane.localeCompare(second.lane) || first.text.localeCompare(second.text)),
    crossRow: crossRowOfScene(scene, mainBoxes, operators),
    operators: operators
      .map((operator) => ({ op: operator.op, owner: ownerOf(operator, panels, bodies, axis, sideBoxes) }))
      .sort((first, second) => first.op.localeCompare(second.op) || first.owner.localeCompare(second.owner)),
  };
}

// ---------------------------------------------------------------------------
// Document side
// ---------------------------------------------------------------------------

const BODY_TAXONOMY: Readonly<Record<string, BodyKind>> = {
  swiglu: 'swiglu',
  moe: 'moe',
  attention: 'attention',
  'linear-attention': 'linear-attention',
  mamba: 'mamba',
  hyper: 'hyper',
  conv: 'conv',
  flow: 'other',
};

function docBodyKind(kind: string): BodyKind {
  return BODY_TAXONOMY[kind] ?? 'other';
}

function richText(value: readonly unknown[] | undefined): string {
  if (value === undefined) return '';
  return value
    .map((run) => (typeof run === 'string' ? run : typeof run === 'object' && run !== null && 'em' in run ? String((run as { em: string }).em) : ' '))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function placedPanels(placed: PlacedDiagram): PlacedNode[] {
  return placed.nodes.filter((node) => node.part.paint === 'panel');
}

function rowOfMainNodes(placed: PlacedDiagram, doc: DiagramDoc): Map<string, number> {
  const main: { id: string; y: number }[] = [];
  const visit = (node: DiagramDoc['main'][number]): void => {
    if (node.kind === 'operation') main.push({ id: node.id, y: placed.nodes.find((candidate) => candidate.id === node.id && candidate.key === node.id)?.rect.y ?? 0 });
    else if (node.kind === 'residual') for (const child of node.children) visit(child);
    else for (const child of node.children) visit(child);
  };
  for (const node of doc.main) visit(node);
  main.sort((first, second) => first.y - second.y);
  return new Map(main.map((entry, index) => [entry.id, index]));
}

export function documentFeatures(doc: DiagramDoc, placed: PlacedDiagram): FeatureRecord {
  const panels = placedPanels(placed).map((node) => node.rect);
  const axis = placed.nodes.filter((node) => node.kind === 'operation' && node.part.paint === 'box').map((node) => centreOf(node.rect).x).sort((first, second) => first - second)[Math.floor(placed.nodes.filter((node) => node.kind === 'operation' && node.part.paint === 'box').length / 2)] ?? 1000;

  const repeats: number[] = [];
  let braces = 0;
  const visit = (node: DiagramDoc['main'][number]): void => {
    if (node.kind === 'operation') return;
    if (node.kind === 'residual') {
      for (const child of node.children) visit(child);
      return;
    }
    if (node.repeat !== undefined) {
      if (node.repeat.brace === true) braces += 1;
      const count = repeatCount(richText(node.repeat.label));
      if (count !== null) repeats.push(count);
    }
    for (const child of node.children) visit(child);
  };
  for (const node of doc.main) visit(node);

  const residualNodes = placed.nodes.filter((node) => node.kind === 'residual' && node.key === node.id).length;
  const sideLabels: string[] = [];
  const sideIds = new Set<string>();
  const collectSides = (node: DiagramDoc['main'][number]): void => {
    if (node.kind === 'operation') {
      if (node.side !== undefined) {
        sideLabels.push(richText(node.side.label));
        sideIds.add(node.side.id);
      }
      return;
    }
    if (node.kind === 'residual') for (const child of node.children) collectSides(child);
    else for (const child of node.children) collectSides(child);
  };
  for (const node of doc.main) collectSides(node);
  const sides = placed.nodes.filter((node) => sideIds.has(node.id)).map((node) => node.rect);

  const bodyKinds = doc.details.map((detail) => docBodyKind(detail.body.kind));
  const moe = doc.details
    .filter((detail) => detail.body.kind === 'moe')
    .map((detail) => {
      const body = detail.body as Extract<DiagramDoc['details'][number]['body'], { kind: 'moe' }>;
      return { shared: badgeNumber(body.shared.badge), routed: badgeNumber(body.routed.badge), experts: 2 };
    });

  const noteNodes = placed.nodes.filter((node) => node.kind === 'note');
  const notes = noteNodes.map((node) => ({ lane: noteLane(node.rect, scenePanelsFromRects(placed, axis), axis), text: '' }));

  const rows = rowOfMainNodes(placed, doc);
  const crossRow = crossRowOfWires(placed, rows, residualIdsFor(doc));

  const residualIds = new Set<string>();
  const collectResiduals = (node: DiagramDoc['main'][number]): void => {
    if (node.kind === 'operation') return;
    if (node.kind === 'residual') residualIds.add(node.id);
    for (const child of node.children) collectResiduals(child);
  };
  for (const node of doc.main) collectResiduals(node);
  const bodyOwner = new Map<string, BodyKind>();
  for (const detail of doc.details) bodyOwner.set(detail.body.id, docBodyKind(detail.body.kind));
  const operators = placed.nodes
    .filter((node) => node.part.paint === 'operator')
    .map((node) => {
      const part = node.part as Extract<PlacedNode['part'], { paint: 'operator' }>;
      const ownerId = node.id.split('#')[0] ?? node.id;
      const kind = bodyOwner.get(ownerId);
      const owner: OperatorOwner =
        kind === 'moe' || kind === 'swiglu'
          ? kind
          : kind !== undefined
            ? 'other'
            : residualIds.has(ownerId)
              ? 'residual'
              : sideIds.has(ownerId)
                ? 'side'
                : 'other';
      return { op: part.operator, owner };
    });

  return {
    panels: panels.map((rect) => ({ tier: tierOf(rect, panels) })).sort((first, second) => first.tier - second.tier),
    repeat: { counts: repeats.sort((first, second) => first - second), braces },
    residuals: residualNodes,
    sides: { count: sides.length, labels: sideLabels.sort() },
    bodies: [...bodyKinds].sort(),
    moe: moe.sort((first, second) => (first.shared ?? 0) - (second.shared ?? 0)),
    notes: notes.sort((first, second) => first.lane.localeCompare(second.lane)),
    crossRow,
    operators: operators.sort((first, second) => first.op.localeCompare(second.op) || first.owner.localeCompare(second.owner)),
  };
}


function residualIdsFor(doc: DiagramDoc): Set<string> {
  const ids = new Set<string>();
  const visit = (node: DiagramDoc['main'][number]): void => {
    if (node.kind === 'operation') return;
    if (node.kind === 'residual') ids.add(node.id);
    for (const child of node.children) visit(child);
  };
  for (const node of doc.main) visit(node);
  return ids;
}

/**
 * Rows a wire endpoint stands for. A main operation is one row; a stack or
 * residual is the range of main rows inside it; an operator is the row of the
 * box it feeds.
 */
export function crossRowOfWires(
  placed: PlacedDiagram,
  rows: ReadonlyMap<string, number>,
  residualIds: ReadonlySet<string> = new Set(),
): number {
  const byKey = new Map<string, PlacedNode>();
  for (const node of placed.nodes) if (!byKey.has(node.key)) byKey.set(node.key, node);
  const adjacency = new Map<string, string[]>();
  const link = (from: string, to: string): void => {
    const list = adjacency.get(from) ?? [];
    list.push(to);
    adjacency.set(from, list);
  };
  for (const wire of placed.wires) {
    link(wire.from, wire.to);
    link(wire.to, wire.from);
  }
  const mainRowsInside = (node: PlacedNode): number[] => {
    const result: number[] = [];
    for (const [id, row] of rows) {
      const main = byKey.get(id);
      if (main !== undefined && containsRect(node.rect, main.rect)) result.push(row);
    }
    return result;
  };
  const rowsAt = (key: string): number[] => {
    const row = rows.get(key.split('#')[0] ?? key);
    if (row !== undefined) return [row];
    const node = byKey.get(key);
    if (node === undefined) return [];
    if (node.kind === 'stack' || node.kind === 'residual') return mainRowsInside(node);
    if (node.part.paint === 'operator') {
      const found: number[] = [];
      for (const neighbour of adjacency.get(key) ?? []) {
        const neighbourRow = rows.get(neighbour.split('#')[0] ?? neighbour);
        if (neighbourRow !== undefined) found.push(neighbourRow);
      }
      return found;
    }
    return mainRowsInside(node);
  };
  let count = 0;
  for (const wire of placed.wires) {
    if (wire.kind === 'residual' || wire.kind === 'detail' || wire.kind === 'note') continue;
    if (residualIds.has(wire.from.split('#')[0] ?? wire.from) || residualIds.has(wire.to.split('#')[0] ?? wire.to)) continue;
    const from = rowsAt(wire.from);
    const to = rowsAt(wire.to);
    if (from.length === 0 || to.length === 0) continue;
    const gap = Math.max(0, Math.max(Math.min(...from) - Math.max(...to), Math.min(...to) - Math.max(...from)) - 1);
    if (gap >= 1) count += 1;
  }
  return count;
}

function scenePanelsFromRects(placed: PlacedDiagram, axis: number): ScenePanel[] {
  const rects = placedPanels(placed).map((node) => node.rect);
  const bodies = new Map<Rect, BodyKind>();
  return rects.map((rect) => ({
    ...rect,
    tier: tierOf(rect, rects),
    texts: [],
    boxes: [],
    operators: [],
    badges: [],
    isDetail: Math.abs(centreOf(rect).x - axis) > 260,
  })).map((panel) => {
    if (bodies.has(panel)) return panel;
    return panel;
  });
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

export function familyItems(record: FeatureRecord, family: FeatureFamily): string[] {
  switch (family) {
    case 'nesting':
      return record.panels.map((panel) => `tier:${panel.tier}`);
    case 'repeat': {
      const items = record.repeat.counts.map((count) => `count:${count}`);
      for (let brace = 0; brace < record.repeat.braces; brace += 1) items.push('brace');
      return items;
    }
    case 'residual':
      return Array.from({ length: record.residuals }, () => 'residual');
    case 'side':
      return Array.from({ length: record.sides.count }, () => 'side');
    case 'body':
      return record.bodies.map((kind) => `body:${kind}`);
    case 'moe':
      return record.moe.flatMap((entry) => [`shared:${entry.shared ?? 'none'}`, `routed:${entry.routed ?? 'none'}`]);
    case 'note':
      return [...new Set(record.notes.map((note) => `lane:${note.lane}`))].sort();
    case 'crossrow':
      return Array.from({ length: record.crossRow }, () => 'crossrow');
    case 'operator':
      return record.operators.filter((operator) => operator.owner !== 'other').map((operator) => `${operator.op}:${operator.owner}`);
  }
}

export function multisetScore(reference: readonly string[], candidate: readonly string[]): { tp: number; fp: number; fn: number } {
  const counts = new Map<string, number>();
  for (const item of candidate) counts.set(item, (counts.get(item) ?? 0) + 1);
  let tp = 0;
  for (const item of reference) {
    const left = counts.get(item) ?? 0;
    if (left > 0) {
      tp += 1;
      counts.set(item, left - 1);
    }
  }
  const fp = candidate.length - tp;
  const fn = reference.length - tp;
  return { tp, fp, fn };
}

export function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 1 : numerator / denominator;
}

export function scorePair(reference: FeatureRecord, candidate: FeatureRecord): FamilyScore[] {
  const out: FamilyScore[] = [];
  for (const family of FEATURE_FAMILIES) {
    const expected = familyItems(reference, family);
    const got = familyItems(candidate, family);
    const { tp, fp, fn } = multisetScore(expected, got);
    const precision = ratio(tp, tp + fp);
    const recall = ratio(tp, tp + fn);
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
    out.push({
      family,
      precision,
      recall,
      f1,
      truePositive: tp,
      falsePositive: fp,
      falseNegative: fn,
      exact: expected.length === 0 && got.length === 0 ? 1 : tp === expected.length && fp === 0 ? 1 : 0,
    });
  }
  return out;
}

export interface AggregateScore {
  readonly family: FeatureFamily;
  readonly precision: number;
  readonly recall: number;
  readonly f1: number;
  readonly truePositive: number;
  readonly falsePositive: number;
  readonly falseNegative: number;
  readonly exactRows: number;
}

export function aggregate(scores: readonly (readonly FamilyScore[])[]): AggregateScore[] {
  return FEATURE_FAMILIES.map((family) => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let exactRows = 0;
    for (const row of scores) {
      const score = row.find((entry) => entry.family === family)!;
      tp += score.truePositive;
      fp += score.falsePositive;
      fn += score.falseNegative;
      exactRows += score.exact;
    }
    const precision = ratio(tp, tp + fp);
    const recall = ratio(tp, tp + fn);
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
    return { family, precision, recall, f1, truePositive: tp, falsePositive: fp, falseNegative: fn, exactRows };
  });
}

/** Diagnostic view of the scene parse: panels, their text, bodies and operators. */
export function sceneDebug(scene: SceneLike): unknown {
  const boxes = boxesOfScene(scene);
  const axis = mainAxisOfScene(scene, boxes);
  const operators = [...textOperators(scene), ...svgOperators(scene)];
  const panels = scenePanels(scene, axis, boxes, operators);
  return {
    slug: scene.slug,
    axis,
    operators: operators.map((operator) => ({ op: operator.op, rect: operator.rect })),
    panels: panels.map((panel) => ({
      rect: { x: panel.x, y: panel.y, width: panel.width, height: panel.height },
      tier: panel.tier,
      detail: panel.isDetail,
      body: classifyBody(panel),
      bad: panel.badges,
      ops: panel.operators.map((operator) => operator.op),
      boxes: panel.boxes.map((box) => box.text),
      texts: panel.texts,
    })),
  };
}

/** The scene's operator list, shared with the image-oracle check. */
export function sceneOperators(scene: SceneLike): { readonly op: 'add' | 'multiply'; readonly rect: Rect }[] {
  return [...textOperators(scene), ...svgOperators(scene)].map((operator) => ({ op: operator.op, rect: operator.rect }));
}
