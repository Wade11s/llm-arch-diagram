import type { Diagnostic, DiagramDoc, Metrics, PlacedDiagram, PlacedNode, RichText } from './model.ts';
import { DiagramError } from './model.ts';
import { DEFAULT_METRICS } from './metrics.ts';
import { layoutDiagram } from './layout.ts';
import { measureRichText, widthOf } from './text-width.ts';

function overlaps(a: PlacedNode, b: PlacedNode): boolean {
  const left = Math.max(a.rect.x, b.rect.x);
  const right = Math.min(a.rect.x + a.rect.width, b.rect.x + b.rect.width);
  const top = Math.max(a.rect.y, b.rect.y);
  const bottom = Math.min(a.rect.y + a.rect.height, b.rect.y + b.rect.height);
  return right > left && bottom > top;
}

/**
 * Two nodes belong together when one is authored inside the other: a panel and
 * its children, or an expert and the badge attached to its corner. Those pairs
 * are drawn inside each other on purpose and are never reported.
 */
function related(a: PlacedNode, b: PlacedNode): boolean {
  return a.path === b.path || a.path.startsWith(`${b.path}.`) || b.path.startsWith(`${a.path}.`);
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
    case 'badge':
      return { width: node.rect.width - 12, height: node.rect.height };
    default:
      return { width: node.rect.width, height: node.rect.height };
  }
}

function lineHeightOf(node: PlacedNode, metrics: Metrics): number {
  switch (node.part.paint) {
    case 'note':
      return node.part.lineHeight;
    case 'text':
      return node.part.lineHeight ?? metrics.type.line;
    default:
      return metrics.type.line;
  }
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
      return measure(part.runs, part.fontSize, part.weight);
    case 'badge': {
      const width = widthOf(part.text, part.fontSize, part.weight);
      if (width > limit.width) {
        return {
          code: 'text.overflow',
          path: node.path,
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
        const result = measure(bullet, metrics.type.bullet, 400);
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
  const found: Diagnostic[] = [];

  for (const node of placed.nodes) {
    const { x, y, width, height } = node.rect;
    if (x < 0 || y < 0 || x + width > placed.width || y + height > placed.height) {
      found.push({
        code: 'layout.outside-canvas',
        path: node.path,
        message: `${node.kind} at ${x},${y} ${width}x${height} leaves the ${placed.width}x${placed.height} canvas`,
      });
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
          ? a.message < b.message
            ? -1
            : a.message > b.message
              ? 1
              : 0
          : a.code < b.code
            ? -1
            : 1
        : a.path < b.path
          ? -1
          : 1,
    );
}

/** Place and check a document. Never throws on a geometry problem. */
export function checkDiagram(
  doc: DiagramDoc,
  metrics: Metrics = DEFAULT_METRICS,
): readonly Diagnostic[] {
  return checkPlaced(layoutDiagram(doc, metrics), metrics);
}

/** Reject the diagnostics of a placement with the first one as the headline. */
export function reject(diagnostics: readonly Diagnostic[]): void {
  const [first, ...rest] = diagnostics;
  if (first === undefined) return;
  throw new DiagramError([{ ...first }, ...rest.map((diagnostic) => ({ ...diagnostic }))]);
}
