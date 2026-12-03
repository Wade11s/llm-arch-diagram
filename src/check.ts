import type { DiagramDoc, Diagnostic, Metrics, PlacedDiagram, PlacedNode, RichText } from './model.ts';
import { DiagramError } from './model.ts';
import { DEFAULT_METRICS } from './metrics.ts';
import { layoutDiagram } from './layout.ts';
import { measureRichText, widthOf } from './text-width.ts';

function screens(node: PlacedNode): string {
  return node.path;
}

function related(a: PlacedNode, b: PlacedNode): boolean {
  return (
    a.path === b.path || a.path.startsWith(`${b.path}.`) || b.path.startsWith(`${a.path}.`)
  );
}

function overlaps(a: PlacedNode, b: PlacedNode): boolean {
  const left = Math.max(a.rect.x, b.rect.x);
  const right = Math.min(a.rect.x + a.rect.width, b.rect.x + b.rect.width);
  const top = Math.max(a.rect.y, b.rect.y);
  const bottom = Math.min(a.rect.y + a.rect.height, b.rect.y + b.rect.height);
  return right > left && bottom > top;
}

function textLimit(node: PlacedNode, metrics: Metrics): { width: number; height: number } {
  switch (node.part.paint) {
    case 'box': {
      const inset = metrics.panel.paddingX + metrics.panel.border;
      return {
        width: node.rect.width - inset * 2,
        height: node.rect.height - metrics.panel.border * 2,
      };
    }
    case 'badge':
      return {
        width: node.rect.width - metrics.node.badgePadding * 2,
        height: node.rect.height,
      };
    default:
      return { width: node.rect.width, height: node.rect.height };
  }
}

function lineHeightOf(node: PlacedNode, metrics: Metrics): number {
  return node.part.paint === 'text' && node.part.lineHeight !== undefined
    ? node.part.lineHeight
    : metrics.type.line;
}

function overflowOf(node: PlacedNode, metrics: Metrics): Diagnostic | undefined {
  const part = node.part;
  const lineHeight = lineHeightOf(node, metrics);
  const limit = textLimit(node, metrics);

  const measure = (runs: RichText, fontSize: number, weight: 400 | 700): Diagnostic | undefined => {
    const measured = measureRichText(runs, fontSize, weight);
    const widest = measured.lines.reduce((max, line) => Math.max(max, line), 0);
    if (widest > limit.width) {
      return {
        code: 'text.overflow',
        path: screens(node),
        message: `${node.kind} text is ${widest}px wide, the box allows ${limit.width}px`,
      };
    }
    if (measured.count * lineHeight > limit.height) {
      return {
        code: 'text.overflow',
        path: screens(node),
        message: `${node.kind} text needs ${measured.count * lineHeight}px of height, the box allows ${limit.height}px`,
      };
    }
    return undefined;
  };

  switch (part.paint) {
    case 'box':
      return measure(part.runs, part.fontSize, part.weight);
    case 'badge': {
      const width = widthOf(part.text, part.fontSize, part.weight);
      if (width > limit.width) {
        return {
          code: 'text.overflow',
          path: screens(node),
          message: `badge text is ${width}px wide, the badge allows ${limit.width}px`,
        };
      }
      return undefined;
    }
    case 'note': {
      const found =
        part.runs === undefined ? undefined : measure(part.runs, part.fontSize, part.weight);
      if (found !== undefined) return found;
      for (const bullet of part.bullets) {
        const withPrefix: RichText = ['• ', ...bullet];
        const result = measure(withPrefix, part.fontSize, part.weight);
        if (result !== undefined) return result;
      }
      return undefined;
    }
    case 'text':
      return measure(part.runs, part.fontSize, part.weight);
    default:
      return undefined;
  }
}

/** All geometric findings for an already placed diagram, in a stable order. */
export function checkPlaced(
  placed: PlacedDiagram,
  metrics: Metrics = DEFAULT_METRICS,
): readonly Diagnostic[] {
  return inspect(placed, metrics, true);
}

/**
 * The width check needs the authored document: an explicit `width` is an exact
 * canvas width, so a width narrower than the auto-sized content is one root
 * finding instead of one finding per overflowing node.
 */
function widthFinding(doc: DiagramDoc, metrics: Metrics): Diagnostic | undefined {
  if (doc.width === undefined) return undefined;
  const { width: _requested, ...auto } = doc;
  const required = layoutDiagram(auto, metrics).width;
  if (doc.width >= required) return undefined;
  return {
    code: 'layout.outside-canvas',
    path: 'width',
    message: `width ${doc.width}px is narrower than the ${required}px this content needs; omit width to auto-size`,
  };
}

function inspect(
  placed: PlacedDiagram,
  metrics: Metrics,
  nodeOutsideCanvas: boolean,
): readonly Diagnostic[] {
  const found: Diagnostic[] = [];

  if (nodeOutsideCanvas) {
    for (const node of placed.nodes) {
      const { x, y, width, height } = node.rect;
      if (x < 0 || y < 0 || x + width > placed.width || y + height > placed.height) {
        found.push({
          code: 'layout.outside-canvas',
          path: screens(node),
          message: `${node.kind} at ${x},${y} ${width}x${height} leaves the ${placed.width}x${placed.height} canvas`,
        });
      }
    }
  }

  for (let index = 0; index < placed.nodes.length; index++) {
    const first = placed.nodes[index];
    if (first === undefined) continue;
    for (let other = index + 1; other < placed.nodes.length; other++) {
      const second = placed.nodes[other];
      if (second === undefined || related(first, second)) continue;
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
      a.path === b.path
        ? a.code === b.code
          ? (a.message < b.message ? -1 : a.message > b.message ? 1 : 0)
          : a.code < b.code
            ? -1
            : 1
        : a.path < b.path
          ? -1
          : 1,
    );
}

/** Diagnostics for a document and the placement laid out from it. */
export function checkDocument(
  doc: DiagramDoc,
  placed: PlacedDiagram,
  metrics: Metrics = DEFAULT_METRICS,
): readonly Diagnostic[] {
  const width = widthFinding(doc, metrics);
  const found = inspect(placed, metrics, width === undefined);
  return width === undefined ? found : [width, ...found];
}

/** Place and check a document. Never throws on a geometry problem. */
export function checkDiagram(
  doc: DiagramDoc,
  metrics: Metrics = DEFAULT_METRICS,
): readonly Diagnostic[] {
  return checkDocument(doc, layoutDiagram(doc, metrics), metrics);
}

/** Reject the diagnostics of a placement with the first one as the headline. */
export function reject(diagnostics: readonly Diagnostic[]): void {
  const [first, ...rest] = diagnostics;
  if (first === undefined) return;
  throw new DiagramError([{ ...first }, ...rest.map((diagnostic) => ({ ...diagnostic }))]);
}
