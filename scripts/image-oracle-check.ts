// Compares the pixel oracle with the DOM scene oracle, one feature at a time.
//
// Usage:
//   bun scripts/image-oracle-check.ts
//   bun scripts/image-oracle-check.ts --image docs/corpus/image-oracle.json \
//     --scene docs/corpus/scene
//
// Each feature is an item multiset. Panels carry their containment tier,
// operators carry their band, notes carry their lane. Precision and recall are
// multiset intersections, so one extra note costs exactly one count.
//
// This file reads no source module. The scene oracle is data.

import { readFileSync } from 'node:fs';
import { sceneOperators } from './corpus-features.ts';
import { join, resolve } from 'node:path';

const PACKAGE = resolve(import.meta.dir, '..');

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SceneElement {
  i: number;
  role: string;
  depth: number;
  rect: Rect;
  text: string;
  innerText: string;
  d?: string;
  markerEnd?: string;
  style: { fill: string | null };
}

interface Scene {
  slug: string;
  canvas: { width: number; height: number };
  elements: SceneElement[];
}

interface ImageRow {
  slug: string;
  source: { width: number; height: number };
  resized: { width: number; height: number };
  axis: { x: number; method: string; confidence: string; support: number };
  panels: { count: number; byTier: Record<string, number>; repeatPanels: number; items: ImagePanel[] };
  boxes: { count: number };
  repeat: { braces: number; repeatPanels: number };
  operators: {
    add: { total: number; residual: number; detail: number; other: number };
    multiply: { total: number; residual: number; detail: number; other: number };
    items: ImageOperator[];
  };
  badges: { count: number };
  notes: { total: number; byLane: Record<string, number> };
  wires: { count: number; excludedPlusBypasses: number };
}

interface ImagePanel {
  x: number;
  y: number;
  w: number;
  h: number;
  tier: number;
  fill: string;
}

interface ImageOperator {
  x: number;
  y: number;
  r: number;
  kind: 'add' | 'multiply';
  band: 'residual' | 'detail' | 'other';
}

interface Report {
  schema: string;
  rows: ImageRow[];
}

const FEATURES = [
  'panels',
  'boxes',
  'repeat',
  'add',
  'multiply',
  'badges',
  'notes',
  'wires',
] as const;
type Feature = (typeof FEATURES)[number];

/** A path as a polyline: first point, last point, and the number of cubic segments. */
function pathPoints(d: string): { first: [number, number] | null; last: [number, number] | null; curves: number; bounds: [number, number, number, number] | null } {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let first: [number, number] | null = null;
  let command = '';
  let curves = 0;
  const xs: number[] = [];
  const ys: number[] = [];
  let index = 0;
  const number = (): number | null => {
    const value = Number(tokens[index]);
    index += 1;
    return Number.isFinite(value) ? value : null;
  };
  while (index < tokens.length) {
    const token = tokens[index]!;
    if (/[a-zA-Z]/.test(token)) {
      command = token;
      index += 1;
      if (command === 'Z' || command === 'z') {
        x = startX;
        y = startY;
        continue;
      }
    }
    const relative = command === command.toLowerCase();
    if (command === 'M' || command === 'm') {
      const nx = number();
      const ny = number();
      if (nx === null || ny === null) break;
      x = relative ? x + nx : nx;
      y = relative ? y + ny : ny;
      startX = x;
      startY = y;
      if (first === null) first = [x, y];
      xs.push(x);
      ys.push(y);
      command = relative ? 'l' : 'L';
      continue;
    }
    if (command === 'L' || command === 'l') {
      const nx = number();
      const ny = number();
      if (nx === null || ny === null) break;
      x = relative ? x + nx : nx;
      y = relative ? y + ny : ny;
    } else if (command === 'H' || command === 'h') {
      const nx = number();
      if (nx === null) break;
      x = relative ? x + nx : nx;
    } else if (command === 'V' || command === 'v') {
      const ny = number();
      if (ny === null) break;
      y = relative ? y + ny : ny;
    } else if (command === 'C' || command === 'c') {
      const values = [number(), number(), number(), number(), number(), number()];
      if (values.some((value) => value === null)) break;
      curves += 1;
      const [c1x, c1y, c2x, c2y, endX, endY] = values as number[];
      x = relative ? x + endX : endX;
      y = relative ? y + endY : endY;
      xs.push(x, relative ? x - endX + c1x : c1x, relative ? x - endX + c2x : c2x);
      ys.push(y, relative ? y - endY + c1y : c1y, relative ? y - endY + c2y : c2y);
    } else if (command === 'Q' || command === 'q') {
      const values = [number(), number(), number(), number()];
      if (values.some((value) => value === null)) break;
      curves += 1;
      const [c1x, c1y, endX, endY] = values as number[];
      x = relative ? x + endX : endX;
      y = relative ? y + endY : endY;
      xs.push(x, relative ? x - endX + c1x : c1x);
      ys.push(y, relative ? y - endY + c1y : c1y);
    } else if (command === 'S' || command === 's' || command === 'T' || command === 't') {
      // Not used by the corpus paths; consume conservatively.
      const nx = number();
      const ny = number();
      if (nx === null || ny === null) break;
      x = relative ? x + nx : nx;
      y = relative ? y + ny : ny;
    } else {
      // A command this script does not know; stop rather than guess.
      break;
    }
    xs.push(x);
    ys.push(y);
  }
  const last: [number, number] | null = xs.length > 0 ? [x, y] : null;
  const bounds: [number, number, number, number] | null =
    xs.length > 0 ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : null;
  return { first, last, curves, bounds };
}

function binAxis(boxes: Rect[], width: number): number {
  const bins = new Map<number, number[]>();
  for (const box of boxes) {
    const centre = box.x + box.width / 2;
    if (centre > width * 0.62) continue;
    const bin = Math.floor(centre / 80);
    const values = bins.get(bin) ?? [];
    values.push(centre);
    bins.set(bin, values);
  }
  const sorted = [...bins.entries()].sort((first, second) => second[1].length - first[1].length || first[0] - second[0]);
  const best = sorted[0];
  if (best === undefined) return width * 0.38;
  return best[1].reduce((sum, value) => sum + value, 0) / best[1].length;
}

function pitchOf(boxes: Rect[]): number {
  const tops = [...new Set(boxes.map((box) => Math.round(box.y + box.height / 2)))].sort((first, second) => first - second);
  const gaps: number[] = [];
  for (let index = 1; index < tops.length; index += 1) {
    const gap = tops[index]! - tops[index - 1]!;
    if (gap > 20) gaps.push(gap);
  }
  if (gaps.length === 0) {
    const heights = boxes.map((box) => box.height).sort((first, second) => first - second);
    return (heights[Math.floor(heights.length / 2)] ?? 80) * 1.8;
  }
  gaps.sort((first, second) => first - second);
  return gaps[Math.floor(gaps.length / 2)]!;
}

function laneOf(item: Rect, panels: Rect[], axis: number, width: number, height: number): string {
  const panelTop = panels.length === 0 ? height * 0.1 : Math.min(...panels.map((panel) => panel.y));
  const panelBottom = panels.length === 0 ? height * 0.9 : Math.max(...panels.map((panel) => panel.y + panel.height));
  const panelLeft = panels.length === 0 ? width * 0.1 : Math.min(...panels.map((panel) => panel.x));
  const panelRight = panels.length === 0 ? width * 0.9 : Math.max(...panels.map((panel) => panel.x + panel.width));
  if (item.y + item.height <= panelTop) return 'header';
  if (item.y >= panelBottom) return 'footer';
  for (const panel of panels) {
    if (
      item.x >= panel.x &&
      item.y >= panel.y &&
      item.x + item.width <= panel.x + panel.width &&
      item.y + item.height <= panel.y + panel.height
    ) {
      return 'detail';
    }
  }
  if (item.x + item.width <= panelLeft) return 'left';
  if (item.x >= panelRight) return 'right';
  if (item.x + item.width / 2 < axis) return 'left';
  return 'right';
}

interface Items {
  panels: string[];
  boxes: string[];
  repeat: string[];
  add: string[];
  multiply: string[];
  badges: string[];
  notes: string[];
  wires: string[];
  axis: number;
}

function sceneItems(scene: Scene): Items {
  const width = scene.canvas.width;
  const height = scene.canvas.height;
  const elements = scene.elements;
  const panels = elements.filter((element) => element.role === 'panel');
  const panelRects = panels.map((panel) => panel.rect);
  const boxes = elements.filter((element) => element.role === 'box');
  const boxRects = boxes.map((box) => box.rect);
  const axis = binAxis(boxRects, width);
  const pitch = pitchOf(boxRects);
  const operators = sceneOperators(scene as unknown as Parameters<typeof sceneOperators>[0]);

  // A brace is a short, curved, unmarked path inside a panel lower-left band.
  const braces = elements.filter((element) => {
    if (element.role !== 'path' || element.markerEnd !== undefined || element.d === undefined) return false;
    const path = pathPoints(element.d);
    if (path.curves < 2 || path.bounds === null) return false;
    const [x0, y0, x1, y1] = path.bounds;
    const braceWidth = x1 - x0;
    const braceHeight = y1 - y0;
    if (braceWidth > 120 || braceHeight < 40 || braceHeight > 260) return false;
    return panels.some((panel) => {
      const left = panel.rect.x;
      const bottom = panel.rect.y + panel.rect.height;
      return x0 >= left - 100 && x1 <= left + 140 && y1 >= panel.rect.y + panel.rect.height * 0.35 && y0 <= bottom + 90;
    });
  });

  const parentOf = (panel: SceneElement): SceneElement | undefined => {
    const area = (element: SceneElement): number => element.rect.width * element.rect.height;
    return panels
      .filter(
        (other) =>
          other !== panel &&
          area(other) > area(panel) &&
          panel.rect.x >= other.rect.x - 4 &&
          panel.rect.y >= other.rect.y - 4 &&
          panel.rect.x + panel.rect.width <= other.rect.x + other.rect.width + 4 &&
          panel.rect.y + panel.rect.height <= other.rect.y + other.rect.height + 4,
      )
      .sort((first, second) => area(first) - area(second))[0];
  };

  // The repeat tier is the nested panel in the main column painted a
  // different fill from its parent. This is the same fact the image oracle
  // measures, so a labelled repeat tier with no brace still counts.
  const distance = (first: string | null, second: string | null): number => {
    if (first === null || second === null) return 255;
    if (!/^#[0-9a-f]{6}$/i.test(first) || !/^#[0-9a-f]{6}$/i.test(second)) return 255;
    const channels = (value: string): number[] => [1, 3, 5].map((index) => Number.parseInt(value.slice(index, index + 2), 16));
    const a = channels(first);
    const b = channels(second);
    return Math.abs(a[0]! - b[0]!) + Math.abs(a[1]! - b[1]!) + Math.abs(a[2]! - b[2]!);
  };
  const repeatPanels = panels.filter((panel) => {
    const parent = parentOf(panel);
    if (parent === undefined) return false;
    const centre = panel.rect.x + panel.rect.width / 2;
    return distance(panel.style.fill, parent.style.fill) >= 30 && Math.abs(centre - axis) <= width * 0.22;
  });

  const item: Items = {
    panels: panels.map((panel) => `panel@tier${panel.depth}`),
    boxes: boxes.map(() => 'box'),
    repeat: [...braces.map(() => 'brace'), ...repeatPanels.map(() => 'repeat-panel')],
    add: [],
    multiply: [],
    badges: elements.filter((element) => element.role === 'badge').map(() => 'badge'),
    notes: [],
    wires: [],
    axis,
  };

  for (const operator of operators) {
    const kind = operator.op;
    const centre = operator.rect.x + operator.rect.width / 2;
    const band =
      Math.abs(centre - axis) <= width * 0.13
        ? 'residual'
        : centre > axis + width * 0.13
          ? 'detail'
          : 'other';
    item[kind].push(`${kind}@${band}`);
  }

  const labelElements = elements.filter(
    (element) => ['label', 'svg-text'].includes(element.role) && element.innerText.trim() !== '' && !/sebastian raschka/i.test(element.innerText),
  );
  const contains = (outer: Rect, inner: Rect): boolean =>
    inner.x >= outer.x - 2 && inner.y >= outer.y - 2 && inner.x + inner.width <= outer.x + outer.width + 2 && inner.y + inner.height <= outer.y + outer.height + 2;
  for (const element of labelElements) {
    const centreX = element.rect.x + element.rect.width / 2;
    const centreY = element.rect.y + element.rect.height / 2;
    // A box label is box text, not a note. A nested span repeats a parent
    // label's text, so the leaf line is the one visual line.
    if (boxes.some((box) => centreX >= box.rect.x && centreX <= box.rect.x + box.rect.width && centreY >= box.rect.y && centreY <= box.rect.y + box.rect.height)) continue;
    if (elements.some((other) => other.role === 'badge' && contains(other.rect, element.rect))) continue;
    if (elements.some((other) => other.role === 'operator' && contains(other.rect, element.rect))) continue;
    if (
      labelElements.some(
        (other) =>
          other !== element &&
          contains(other.rect, element.rect) &&
          (other.rect.width * other.rect.height > element.rect.width * element.rect.height) &&
          other.innerText.trim() !== element.innerText.trim(),
      )
    ) {
      continue;
    }
    const text = element.innerText.trim();
    const lines = Math.max(1, text.split('\n').filter((line) => line.trim() !== '').length);
    const lane = laneOf(element.rect, panelRects, axis, width, height);
    for (let index = 0; index < lines; index += 1) item.notes.push(`note@${lane}`);
  }

  const pluses = operators.filter((operator) => operator.op === 'add');
  for (const element of elements) {
    if (element.role !== 'path' || element.markerEnd === undefined || element.d === undefined) continue;
    const path = pathPoints(element.d);
    if (path.first === null || path.last === null) continue;
    const dy = Math.abs(path.last[1] - path.first[1]);
    const dx = Math.abs(path.last[0] - path.first[0]);
    if (dy <= pitch * 1.6 || dx >= 300) continue;
    const touchesPlus = pluses.some((plus) => {
      const cx = plus.rect.x + plus.rect.width / 2;
      const cy = plus.rect.y + plus.rect.height / 2;
      const reach = Math.max(plus.rect.width, plus.rect.height) / 2 + 14;
      return Math.hypot(path.first![0] - cx, path.first![1] - cy) <= reach || Math.hypot(path.last![0] - cx, path.last![1] - cy) <= reach;
    });
    if (touchesPlus) continue;
    item.wires.push('wire');
  }

  return item;
}

function imageItems(row: ImageRow): Items {
  const add: string[] = [];
  const multiply: string[] = [];
  for (const operator of row.operators.items) {
    const key = `${operator.kind}@${operator.band}`;
    if (operator.kind === 'add') add.push(key);
    else multiply.push(key);
  }
  const notes: string[] = [];
  for (const [lane, count] of Object.entries(row.notes.byLane)) {
    for (let index = 0; index < count; index += 1) notes.push(`note@${lane}`);
  }
  const panels: string[] = [];
  for (const [tier, count] of Object.entries(row.panels.byTier)) {
    for (let index = 0; index < count; index += 1) panels.push(`panel@${tier}`);
  }
  return {
    panels,
    boxes: Array.from({ length: row.boxes.count }, () => 'box'),
    repeat: [
      ...Array.from({ length: row.repeat.braces }, () => 'brace'),
      ...Array.from({ length: row.repeat.repeatPanels }, () => 'repeat-panel'),
    ],
    add,
    multiply,
    badges: Array.from({ length: row.badges.count }, () => 'badge'),
    notes,
    wires: Array.from({ length: row.wires.count }, () => 'wire'),
    axis: row.axis.x,
  };
}

function multisetIntersection(first: string[], second: string[]): number {
  const counts = new Map<string, number>();
  for (const value of second) counts.set(value, (counts.get(value) ?? 0) + 1);
  let overlap = 0;
  for (const value of first) {
    const available = counts.get(value) ?? 0;
    if (available > 0) {
      overlap += 1;
      counts.set(value, available - 1);
    }
  }
  return overlap;
}

interface Score {
  image: number;
  scene: number;
  overlap: number;
  exact: boolean;
}

function main(): number {
  const args = process.argv.slice(2);
  const option = (name: string, fallback: string): string => {
    const index = args.indexOf(name);
    return index < 0 ? fallback : (args[index + 1] ?? fallback);
  };
  const imagePath = resolve(PACKAGE, option('--image', 'docs/corpus/image-oracle.json'));
  const sceneDir = resolve(PACKAGE, option('--scene', 'docs/corpus/scene'));
  const samples = option('--samples', '').split(',').filter(Boolean);
  const report = JSON.parse(readFileSync(imagePath, 'utf8')) as Report;
  const index = JSON.parse(readFileSync(join(sceneDir, 'index.json'), 'utf8')) as { rows: { slug: string }[] };
  const images = new Map(report.rows.map((row) => [row.slug, row]));

  const scores = new Map<Feature, Score[]>();
  for (const feature of FEATURES) scores.set(feature, []);
  const axisDeltas: { slug: string; image: number; scene: number; delta: number }[] = [];
  const missing: string[] = [];
  const detail = new Map<string, { slug: string; image: Items; scene: Items }>();

  for (const entry of index.rows) {
    const image = images.get(entry.slug);
    if (image === undefined) {
      missing.push(entry.slug);
      continue;
    }
    const scene = JSON.parse(readFileSync(join(sceneDir, `${entry.slug}.json`), 'utf8')) as Scene;
    const fromScene = sceneItems(scene);
    const fromImage = imageItems(image);
    detail.set(entry.slug, { slug: entry.slug, image: fromImage, scene: fromScene });
    axisDeltas.push({
      slug: entry.slug,
      image: fromImage.axis,
      scene: fromScene.axis,
      delta: Math.abs(fromImage.axis - fromScene.axis),
    });
    for (const feature of FEATURES) {
      const overlap = multisetIntersection(fromImage[feature], fromScene[feature]);
      scores.get(feature)!.push({
        image: fromImage[feature].length,
        scene: fromScene[feature].length,
        overlap,
        exact: overlap === fromImage[feature].length && overlap === fromScene[feature].length,
      });
    }
  }

  console.log(
    `image oracle ${report.schema} vs scene ${index.rows.length} rows` +
      (missing.length > 0 ? `; ${missing.length} slugs absent from the image report: ${missing.slice(0, 5).join(', ')}` : ''),
  );
  const header = `${'feature'.padEnd(11)} ${'image'.padStart(7)} ${'scene'.padStart(7)} ${'P'.padStart(6)} ${'R'.padStart(6)} ${'F1'.padStart(6)}  ${'exact'.padStart(7)}  micro-detail`;
  console.log(header);
  let totalF1 = 0;
  let totalExact = 0;
  for (const feature of FEATURES) {
    const rows = scores.get(feature)!;
    const image = rows.reduce((sum, row) => sum + row.image, 0);
    const scene = rows.reduce((sum, row) => sum + row.scene, 0);
    const overlap = rows.reduce((sum, row) => sum + row.overlap, 0);
    const precision = image === 0 ? 1 : overlap / image;
    const recall = scene === 0 ? 1 : overlap / scene;
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
    const exact = rows.filter((row) => row.exact).length;
    totalF1 += f1;
    totalExact += exact;
    console.log(
      `${feature.padEnd(11)} ${String(image).padStart(7)} ${String(scene).padStart(7)} ` +
        `${precision.toFixed(3).padStart(6)} ${recall.toFixed(3).padStart(6)} ${f1.toFixed(3).padStart(6)}  ` +
        `${String(exact).padStart(4)}/${String(rows.length).padEnd(3)}  ${overlap}/${image} item overlap`,
    );
  }
  console.log(`mean F1 ${(totalF1 / FEATURES.length).toFixed(3)}; exact rows ${totalExact}/${FEATURES.length * index.rows.length}`);

  axisDeltas.sort((first, second) => first.delta - second.delta);
  const deltas = axisDeltas.map((row) => row.delta);
  const median = deltas.length === 0 ? 0 : deltas[Math.floor(deltas.length / 2)]!;
  const within = (limit: number): number => deltas.filter((delta) => delta <= limit).length;
  console.log(
    `main axis: median |delta| ${median.toFixed(1)}px; <=40px ${within(40)}/${deltas.length}; ` +
      `<=100px ${within(100)}/${deltas.length}; max ${(deltas.at(-1) ?? 0).toFixed(1)}px`,
  );

  // Worst rows by summed feature F1, so a failure is locatable.
  const perSlug = new Map<string, { sum: number; parts: string[] }>();
  for (const row of report.rows) {
    if (!index.rows.some((entry) => entry.slug === row.slug)) continue;
    perSlug.set(row.slug, { sum: 0, parts: [] });
  }
  for (const feature of FEATURES) {
    const rows = scores.get(feature)!;
    const slugs = index.rows.filter((entry) => images.has(entry.slug)).map((entry) => entry.slug);
    rows.forEach((row, position) => {
      const slug = slugs[position]!;
      const precision = row.image === 0 ? 1 : row.overlap / row.image;
      const recall = row.scene === 0 ? 1 : row.overlap / row.scene;
      const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
      const entry = perSlug.get(slug)!;
      entry.sum += f1;
      if (f1 < 0.999) entry.parts.push(`${feature} ${row.image}/${row.scene}`);
    });
  }
  const worst = [...perSlug.entries()].sort((first, second) => first[1].sum - second[1].sum).slice(0, 10);
  console.log('\nworst rows (image/scene counts):');
  for (const [slug, entry] of worst) {
    console.log(`  ${slug}: ${entry.parts.join(', ') || 'none'}`);
  }

  if (samples.length > 0) {
    console.log('\nsample detail (image / scene):');
    for (const slug of samples) {
      const entry = detail.get(slug);
      if (entry === undefined) {
        console.log(`  ${slug}: absent`);
        continue;
      }
      console.log(`  ${slug}`);
      for (const feature of FEATURES) {
        const image = entry.image[feature];
        const scene = entry.scene[feature];
        const overlap = multisetIntersection(image, scene);
        console.log(
          `    ${feature.padEnd(9)} image ${String(image.length).padStart(3)} scene ${String(scene.length).padStart(3)} overlap ${String(overlap).padStart(3)}  ${JSON.stringify(scene)}`,
        );
      }
      console.log(`    axis image ${entry.image.axis.toFixed(1)} scene ${entry.scene.axis.toFixed(1)} delta ${Math.abs(entry.image.axis - entry.scene.axis).toFixed(1)}`);
    }
  }

  const wide = axisDeltas.filter((row) => row.delta > 40);
  if (wide.length > 0) {
    console.log('\naxis delta over 40 px:');
    for (const row of wide) console.log(`  ${row.slug}: image ${row.image.toFixed(1)} scene ${row.scene.toFixed(1)} delta ${row.delta.toFixed(1)}`);
  }

  return 0;
}

process.exit(main());
