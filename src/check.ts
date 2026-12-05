import type { Diagnostic, DiagramDoc, MeasuredText, Metrics, PlacedDiagram, PlacedNode, RichText } from './model.ts';
import { DiagramError } from './model.ts';
import { DEFAULT_METRICS } from './metrics.ts';
import { layoutDiagram } from './layout.ts';
import { advanceOf, measureRichText, TEXT_UNITS_PER_EM } from './text-width.ts';
import { checkConnections } from './ports.ts';
import { centerOf, snap } from './geometry.ts';

function overlaps(a: PlacedNode, b: PlacedNode): boolean {
  const aRect = a.paintRect ?? a.rect;
  const bRect = b.paintRect ?? b.rect;
  const left = Math.max(aRect.x, bRect.x);
  const right = Math.min(aRect.x + aRect.width, bRect.x + bRect.width);
  const top = Math.max(aRect.y, bRect.y);
  const bottom = Math.min(aRect.y + aRect.height, bRect.y + bRect.height);
  return right > left && bottom > top;
}

function authoredInside(a: PlacedNode, b: PlacedNode): boolean {
  return a.path === b.path || a.path.startsWith(`${b.path}.`) || b.path.startsWith(`${a.path}.`);
}

function braceInkPoints(node: PlacedNode): readonly { readonly x: number; readonly y: number }[] {
  const part = node.part;
  if (part.paint !== 'brace') return [];
  const toPlaced = (x: number, y: number): { readonly x: number; readonly y: number } => ({
    x: node.rect.x + (x / part.units.width) * node.rect.width,
    y: node.rect.y + (y / part.units.height) * node.rect.height,
  });
  const tokens = part.path.match(/[MCLZ]|-?\d+(?:\.\d+)?/g) ?? [];
  const points: { x: number; y: number }[] = [];
  let index = 0;
  let current = { x: 0, y: 0 };
  const number = (): number => {
    const value = Number(tokens[index]);
    index += 1;
    return value;
  };
  while (index < tokens.length) {
    const command = tokens[index];
    index += 1;
    if (command === 'Z') continue;
    if (command === 'M' || command === 'L') {
      current = { x: number(), y: number() };
      points.push(toPlaced(current.x, current.y));
      continue;
    }
    if (command !== 'C') return [];
    const c1 = { x: number(), y: number() };
    const c2 = { x: number(), y: number() };
    const end = { x: number(), y: number() };
    const start = current;
    for (let step = 1; step <= 16; step += 1) {
      const t = step / 16;
      const u = 1 - t;
      points.push(toPlaced(
        u * u * u * start.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * end.x,
        u * u * u * start.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * end.y,
      ));
    }
    current = end;
  }
  return points;
}

function countInsideOwnBrace(a: PlacedNode, b: PlacedNode): boolean {
  let count: PlacedNode;
  let brace: PlacedNode;
  if (a.key === `${a.id}#count` && b.key === `${a.id}#brace`) {
    count = a;
    brace = b;
  } else if (b.key === `${b.id}#count` && a.key === `${b.id}#brace`) {
    count = b;
    brace = a;
  } else {
    return false;
  }
  if (count.kind !== 'decoration' || brace.kind !== 'decoration') return false;
  const paint = count.paintRect ?? count.rect;
  const ink = braceInkPoints(brace).filter((point) => point.y >= paint.y && point.y <= paint.y + paint.height);
  return ink.length === 0 || Math.min(...ink.map((point) => point.x)) > paint.x + paint.width;
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function textLimit(node: PlacedNode, metrics: Metrics): { width: number; height: number } {
  switch (node.part.paint) {
    case 'box': {
      const inset = node.part.inset + metrics.panel.border;
      return {
        width: node.rect.width - inset * 2,
        height: node.rect.height - metrics.panel.border * 2,
      };
    }
    default:
      return { width: node.rect.width, height: node.rect.height };
  }
}

function lineHeightOf(node: PlacedNode, metrics: Metrics): number {
  switch (node.part.paint) {
    case 'box':
      return node.part.measurement?.lineHeight ?? node.part.lineHeight;
    case 'note':
      return node.part.measurement?.text?.lineHeight
        ?? node.part.measurement?.bullets[0]?.lineHeight
        ?? node.part.lineHeight;
    case 'badge':
      return node.part.measurement?.lineHeight ?? metrics.type.line;
    case 'operator':
      return node.part.measurement?.lineHeight ?? metrics.type.line;
    case 'text':
      return node.part.measurement?.lineHeight ?? node.part.lineHeight ?? metrics.type.line;
    default:
      return metrics.type.line;
  }
}

function overflowOf(node: PlacedNode, metrics: Metrics): Diagnostic | undefined {
  const part = node.part;
  const lineHeight = lineHeightOf(node, metrics);
  const limit = textLimit(node, metrics);

  const measure = (
    runs: RichText,
    fontSize: number,
    weight: 400 | 700,
    shared?: MeasuredText,
  ): Diagnostic | undefined => {
    const current = measureRichText(runs, fontSize, weight);
    if (
      shared !== undefined &&
      (shared.fontSize !== fontSize ||
        shared.weight !== weight ||
        shared.count !== current.count ||
        shared.lines.some((width, index) => width !== current.lines[index]) ||
        (shared.lineHeight !== undefined && shared.lineHeight !== lineHeight))
    ) {
      return {
        code: 'text.measurement-stale',
        path: node.path,
        message: 'text measurement is stale for the rendered runs or line height',
      };
    }
    const measured = shared ?? current;
    const widest = measured.lines.reduce((max, line) => Math.max(max, line), 0);
    if (widest > limit.width) {
      return {
        code: 'text.overflow',
        path: node.path,
        message: `${node.kind} text is ${widest}px wide, the box allows ${limit.width}px`,
      };
    }
    if (measured.count * lineHeight > limit.height) {
      return {
        code: 'text.overflow',
        path: node.path,
        message: `${node.kind} text needs ${measured.count * lineHeight}px of height, the box allows ${limit.height}px`,
      };
    }
    return undefined;
  };

  switch (part.paint) {
    case 'box':
      return measure(part.runs, part.fontSize, part.weight, part.measurement);
    case 'badge':
      return measure([part.text], part.fontSize, part.weight, part.measurement);
    case 'note': {
      const found =
        part.runs === undefined
          ? undefined
          : measure(part.runs, part.fontSize, part.weight, part.measurement?.text);
      if (found !== undefined) return found;
      for (const [index, bullet] of part.bullets.entries()) {
        const result = measure(
          bullet,
          metrics.type.bullet,
          400,
          part.measurement?.bullets[index],
        );
        if (result !== undefined) return result;
      }
      return undefined;
    }
    case 'text':
      return measure(part.runs, part.fontSize, part.weight, part.measurement);
    case 'operator':
      return measure([part.operator === 'add' ? '+' : '×'], part.fontSize, 400, part.measurement);
    default:
      return undefined;
  }
}

/** All geometric findings for an already placed diagram, in a stable order. */
export function checkPlaced(
  placed: PlacedDiagram,
  metrics: Metrics = DEFAULT_METRICS,
): readonly Diagnostic[] {
  const found: Diagnostic[] = [
    ...(placed.diagnostics ?? []),
    ...checkConnections(placed, metrics.panel.border),
  ];
  const canvasEntries = { width: placed.width, height: placed.height };
  const invalidCanvas = Object.entries(canvasEntries).some(([, value]) => {
    if (Number.isFinite(value) && value > 0) return false;
    return true;
  });
  for (const [key, value] of Object.entries(canvasEntries)) {
    if (Number.isFinite(value) && value > 0) continue;
    found.push({
      code: 'geometry.invalid',
      path: `canvas.${key}`,
      message: `canvas ${key} must be finite and positive, got ${String(value)}`,
    });
  }
  const invalidGeometry = new Set<PlacedNode>();

  for (const node of placed.nodes) {
    const { x, y, width, height } = node.rect;
    const values = { x, y, width, height };
    if (Object.values(values).some((value) => !Number.isFinite(value))) {
      const detail = Object.entries(values)
        .map(([key, value]) => `${key}=${String(value)}`)
        .join(', ');
      found.push({
        code: 'geometry.invalid',
        path: node.path,
        message: `${node.kind} rect is not finite (${detail})`,
      });
      invalidGeometry.add(node);
      continue;
    }
    const sizes = { width, height };
    const invalidSize = Object.entries(sizes).find(([, value]) => value <= 0);
    if (node.part.paint !== 'none' && invalidSize !== undefined) {
      const [key, value] = invalidSize;
      found.push({
        code: 'geometry.invalid',
        path: node.path,
        message: `${node.kind} ${key} must be positive, got ${value}`,
      });
      invalidGeometry.add(node);
      continue;
    }
    const paintArea = node.paintRect;
    if (paintArea !== undefined) {
      if (Object.values(paintArea).some((value) => !Number.isFinite(value))) {
        found.push({
          code: 'geometry.invalid',
          path: `${node.path}.paint`,
          message: `${node.kind} paint bounds are not finite`,
        });
        invalidGeometry.add(node);
        continue;
      }
      const invalidPaintSize = node.part.paint !== 'none' && (paintArea.width <= 0 || paintArea.height <= 0);
      if (invalidPaintSize) {
        found.push({
          code: 'geometry.invalid',
          path: `${node.path}.paint`,
          message: `${node.kind} paint bounds must be positive`,
        });
        invalidGeometry.add(node);
        continue;
      }
    }
    if (node.part.paint === 'operator' && node.part.visualCenter !== undefined && node.part.visualOffset !== undefined) {
      const part = node.part;
      const visualCenter = part.visualCenter;
      const visualOffset = part.visualOffset;
      if (visualCenter === undefined || visualOffset === undefined) continue;
      const glyph = part.operator === 'add' ? '+' : '×';
      const expected = {
        x: (advanceOf(glyph, 400) * part.fontSize) / TEXT_UNITS_PER_EM / 2,
        y: part.fontSize / 2,
      };
      const actual = {
        x: visualCenter.x + visualOffset.x,
        y: visualCenter.y + visualOffset.y,
      };
      if (!Number.isFinite(actual.x) || !Number.isFinite(actual.y) ||
        Math.abs(actual.x - expected.x) > 1e-6 || Math.abs(actual.y - expected.y) > 1e-6
      ) {
        found.push({
          code: 'geometry.invalid',
          path: `${node.path}.visualCenter`,
          message: 'operator visual center and visual offset do not match the measured glyph center',
        });
        invalidGeometry.add(node);
        continue;
      }
    }
    if (node.anchors !== undefined) {
      const geometric = centerOf(node.rect);
      const paint = centerOf(node.paintRect ?? node.rect);
      const anchors = node.anchors;
      const centersMatch =
        anchors.geometricCenter.x === geometric.x &&
        anchors.geometricCenter.y === geometric.y &&
        anchors.paintCenter.x === paint.x &&
        anchors.paintCenter.y === paint.y;
      const edgesMatch =
        anchors.left === node.rect.x &&
        anchors.right === node.rect.x + node.rect.width &&
        anchors.top === node.rect.y &&
        anchors.bottom === node.rect.y + node.rect.height &&
        anchors.centerX === geometric.x &&
        anchors.centerY === geometric.y &&
        anchors.alignmentCenter.x === snap(geometric.x, 'floor') &&
        anchors.alignmentCenter.y === snap(geometric.y, 'floor');
      if (!centersMatch || !edgesMatch) {
        found.push({
          code: 'geometry.invalid',
          path: `${node.path}.anchors.geometricCenter`,
          message: 'derived anchors do not match current layout and paint bounds',
        });
        invalidGeometry.add(node);
        continue;
      }
    }
    if (node.localRect !== undefined && node.transform !== undefined) {
      const local = node.localRect;
      const transform = node.transform;
      const matches =
        Number.isFinite(local.x) && Number.isFinite(local.y) &&
        Number.isFinite(transform.x) && Number.isFinite(transform.y) &&
        local.x + transform.x === node.rect.x &&
        local.y + transform.y === node.rect.y &&
        local.width === node.rect.width &&
        local.height === node.rect.height;
      if (!matches) {
        found.push({
          code: 'geometry.invalid',
          path: `${node.path}.transform`,
          message: 'local bounds and parent transform do not reconstruct the canvas rect',
        });
        invalidGeometry.add(node);
        continue;
      }
    }
    if (!invalidCanvas && (x < 0 || y < 0 || x + width > placed.width || y + height > placed.height)) {
      found.push({
        code: 'layout.outside-canvas',
        path: node.path,
        message: `${node.kind} at ${x},${y} ${width}x${height} leaves the ${placed.width}x${placed.height} canvas`,
      });
    }
    const paint = node.paintRect ?? node.rect;
    if (
      !invalidCanvas &&
      paint !== node.rect &&
      (paint.x < 0 || paint.y < 0 || paint.x + paint.width > placed.width || paint.y + paint.height > placed.height)
    ) {
      found.push({
        code: 'layout.outside-canvas',
        path: `${node.path}.paint`,
        message: `${node.kind} paint bounds leave the ${placed.width}x${placed.height} canvas`,
      });
    }
  }

  for (let index = 0; index < placed.nodes.length; index++) {
    const first = placed.nodes[index];
    if (first === undefined) continue;
    for (let other = index + 1; other < placed.nodes.length; other++) {
      const second = placed.nodes[other];
      if (
        second === undefined ||
        invalidGeometry.has(first) ||
        invalidGeometry.has(second) ||
        authoredInside(first, second) ||
        countInsideOwnBrace(first, second)
      ) continue;
      if (first.part.paint === 'none' || second.part.paint === 'none') continue;
      if (!overlaps(first, second)) continue;
      found.push({
        code: 'layout.overlap',
        path: second.path,
        message: `${second.kind} overlaps ${first.kind} at ${first.path}`,
      });
    }
  }

  for (const node of placed.nodes) {
    if (invalidGeometry.has(node)) continue;
    const overflow = overflowOf(node, metrics);
    if (overflow !== undefined) found.push(overflow);
  }

  const seen = new Set<string>();
  return found
    .filter((diagnostic) => {
      const key = `${diagnostic.code}\u0000${diagnostic.path}\u0000${diagnostic.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) =>
      compareText(a.path, b.path) || compareText(a.code, b.code) || compareText(a.message, b.message),
    );
}

/** Place and check a document. Never throws on a geometry problem. */
export function checkDiagram(
  doc: DiagramDoc,
  metrics: Metrics = DEFAULT_METRICS,
): readonly Diagnostic[] {
  return checkPlaced(layoutDiagram(doc, metrics), metrics);
}

export function reject(diagnostics: readonly Diagnostic[]): void {
  const [first, ...rest] = diagnostics;
  if (first === undefined) return;
  throw new DiagramError([{ ...first }, ...rest.map((diagnostic) => ({ ...diagnostic }))]);
}
