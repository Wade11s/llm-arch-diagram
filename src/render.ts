import type {
  BoxTone,
  DiagramDoc,
  Diagnostic,
  Metrics,
  PlacedDiagram,
  PlacedNode,
  RenderedDiagram,
  RichText,
} from './model.ts';
import { layoutDiagram } from './layout.ts';
import { checkPlaced, reject } from './check.ts';
import type { DiagramTheme, DiagramTokens } from './theme.ts';
import { diagramTheme, metricsFromTokens, tokensFromTheme } from './theme.ts';
import { fail } from './model.ts';

import { ARROW_MARKER } from './connections.ts';

export interface RenderOptions {
  /** An Astryx theme value. The package theme is the default. */
  readonly theme?: DiagramTheme;
  /** Already-resolved tokens. They win over {theme}. */
  readonly tokens?: DiagramTokens;
  /** Geometry. When omitted it follows the type tokens. */
  readonly metrics?: Metrics;
}

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeText(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

const CSS_UNSAFE = /[<>;{}\\\u0000-\u001f\u007f]/;
const CSS_FUNCTION = /(?:url|expression|var)\s*\(/i;
const CSS_COMMENT = /\/\*|\*\//;

/**
 * Reject a token value that would end the declaration or the stylesheet.
 * Colours and the quoted font stack stay legal; escaping is not used because
 * CSS does not read HTML entities.
 */
function assertCssValue(path: string, value: string): string {
  if (value.trim().length === 0) {
    fail('field.invalid', path, 'a theme token must not be empty');
  }
  if (CSS_UNSAFE.test(value) || CSS_FUNCTION.test(value) || CSS_COMMENT.test(value)) {
    fail('field.invalid', path, 'a theme token must be a plain CSS value');
  }
  return value;
}

function checkedTokens(tokens: DiagramTokens): DiagramTokens {
  const checked = (path: string, value: string): string => assertCssValue(`tokens.${path}`, value);
  return {
    ...tokens,
    font: checked('font', tokens.font),
    ink: checked('ink', tokens.ink),
    surface: checked('surface', tokens.surface),
    muted: checked('muted', tokens.muted),
    onFill: checked('onFill', tokens.onFill),
    panel: {
      neutral: checked('panel.neutral', tokens.panel.neutral),
      contrast: checked('panel.contrast', tokens.panel.contrast),
    },
  };
}

function px(value: number): string {
  return `${Math.round(value)}px`;
}

function runsHtml(runs: RichText): string {
  return runs
    .map((run) => {
      if (typeof run === 'string') return escapeText(run);
      if ('br' in run) return '<br>';
      return `<em>${escapeText(run.em)}</em>`;
    })
    .join('');
}

/**
 * One inline wrapper around the runs of a node.
 *
 * A flex parent would turn each run into its own box and collapse the spaces
 * between them, so every node keeps its runs in exactly one inline child.
 */
function runsBlock(runs: RichText): string {
  return `<span class="atlas-runs">${runsHtml(runs)}</span>`;
}

function plainText(runs: RichText): string {
  return runs
    .filter((run): run is string | { readonly em: string } => typeof run === 'string' || 'em' in run)
    .map((run) => (typeof run === 'string' ? run : run.em))
    .join('');
}

function stylesheet(doc: DiagramDoc, tokens: DiagramTokens): string {
  return `
      :root {
        color-scheme: light;
        --atlas-doc-title: ${escapeText(doc.palette.title)};
        --atlas-doc-accent: ${escapeText(doc.palette.accent)};
        --atlas-doc-repeat: ${escapeText(doc.palette.repeat)};
        --atlas-ink: ${tokens.ink};
        --atlas-surface: ${tokens.surface};
        --atlas-muted: ${tokens.muted};
        --atlas-on-fill: ${tokens.onFill};
        --atlas-panel: ${tokens.panel.neutral};
        --atlas-dark: ${tokens.panel.contrast};
        --atlas-stroke: ${px(tokens.stroke)};
        --atlas-font: ${tokens.font};
      }
      * { box-sizing: border-box; }
      html, body { margin: 0; background: var(--atlas-surface); }
      body { color: var(--atlas-ink); font-family: var(--atlas-font); }
      .atlas {
        position: relative;
        background: var(--atlas-surface);
        overflow: hidden;
        isolation: isolate;
      }
      .atlas-wires {
        position: absolute;
        inset: 0;
        z-index: 1;
        overflow: visible;
      }
      .atlas-node {
        position: absolute;
        z-index: 2;
        display: flex;
        align-items: center;
      }
      .atlas-runs { display: block; white-space: nowrap; }
      .atlas-node em { font-style: normal; font-weight: inherit; color: var(--atlas-doc-accent); }
      .atlas-box {
        justify-content: center;
        text-align: center;
        border: var(--atlas-stroke) solid var(--atlas-ink);
      }
      .atlas-box--plain { background: var(--atlas-surface); color: var(--atlas-ink); }
      .atlas-box--muted { background: var(--atlas-panel); color: var(--atlas-ink); }
      .atlas-box--dark { background: var(--atlas-dark); color: var(--atlas-on-fill); }
      .atlas-box--accent {
        background: var(--atlas-surface);
        color: var(--atlas-doc-accent);
        border-color: var(--atlas-doc-accent);
      }
      .atlas-panel {
        z-index: 0;
        border-style: solid;
        border-color: var(--atlas-ink);
      }
      .atlas-panel--outer { background: var(--atlas-panel); }
      .atlas-panel--repeat { background: var(--atlas-doc-repeat); }
      .atlas-operator {
        justify-content: center;
        line-height: 1;
        border: var(--atlas-stroke) solid var(--atlas-ink);
        border-radius: 999px;
        background: var(--atlas-surface);
        color: var(--atlas-ink);
      }
      .atlas-badge {
        justify-content: center;
        border-radius: var(--atlas-radius-badge);
        color: var(--atlas-on-fill);
        line-height: 1;
      }
      .atlas-badge--ink { background: var(--atlas-ink); }
      .atlas-badge--accent { background: var(--atlas-doc-accent); }
      .atlas-text { display: block; }
      .atlas-text--ink { color: var(--atlas-ink); }
      .atlas-text--muted { color: var(--atlas-muted); }
      .atlas-text--accent { color: var(--atlas-doc-accent); }
      .atlas-text--accent em { color: inherit; }
      .atlas-text--title { color: var(--atlas-doc-title); }
      .atlas-text--title em { color: inherit; }
      .atlas-note { display: block; white-space: nowrap; }
      .atlas-bullet { display: block; white-space: nowrap; }
      .atlas-ellipsis { justify-content: flex-start; }
      .atlas-ellipsis i { display: block; background: var(--atlas-ink); }
      .atlas-brace { justify-content: center; color: var(--atlas-ink); }
      .atlas-brace svg { display: block; }
      .atlas-wire { fill: none; stroke-linecap: butt; stroke-linejoin: miter; stroke-width: var(--atlas-stroke); }
      .atlas-wire--flow,
      .atlas-wire--residual,
      .atlas-wire--side { stroke: var(--atlas-ink); }
      .atlas-wire--detail,
      .atlas-wire--note { stroke: var(--atlas-ink); stroke-dasharray: 8 10; }
      .atlas-wire--accent { stroke: var(--atlas-doc-accent); }
    `;
}

function rounded(value: number): number {
  return Math.round(value * 100) / 100;
}

function bracePath(width: number, height: number): string {
  const x = (value: number): number => rounded((value / 35.66) * width);
  const y = (value: number): number => rounded((value / 121) * height);
  return [
    `M ${x(28.09)} ${y(0)}`,
    `C ${x(1.09)} ${y(8)} ${x(-0.91)} ${y(29)} ${x(20.09)} ${y(39)}`,
    `C ${x(42.09)} ${y(50)} ${x(41.09)} ${y(65)} ${x(15.09)} ${y(75)}`,
    `C ${x(-6.91)} ${y(85)} ${x(-5.91)} ${y(105)} ${x(25.09)} ${y(121)}`,
  ].join(' ');
}

function styleOf(node: PlacedNode, extra: readonly string[]): string {
  return [
    `left: ${px(node.rect.x)}`,
    `top: ${px(node.rect.y)}`,
    `width: ${px(node.rect.width)}`,
    `height: ${px(node.rect.height)}`,
    ...extra,
  ].join('; ');
}

function fontStyle(
  part: { readonly fontSize: number; readonly weight: 400 | 700 },
  measurement?: { readonly fontSize: number; readonly weight: 400 | 700 },
): string[] {
  const font = measurement ?? part;
  return [`font-size: ${px(font.fontSize)}`, `font-weight: ${font.weight}`];
}

function toneClass(tone: BoxTone): string {
  return `atlas-box--${tone}`;
}

function renderNode(node: PlacedNode): string | undefined {
  const part = node.part;
  const attrs = `data-key="${escapeText(node.key)}" data-id="${escapeText(node.id)}" data-kind="${node.kind}"`;

  switch (part.paint) {
    case 'box':
      return `<div class="atlas-node atlas-box ${toneClass(part.tone)}" ${attrs} style="${styleOf(node, [
        ...fontStyle(part, part.measurement),
        `line-height: ${px(part.measurement?.lineHeight ?? part.lineHeight)}`,
        `padding-inline: ${px(part.inset)}`,
        `border-radius: ${px(part.radius)}`,
      ])}">${runsBlock(part.runs)}</div>`;
    case 'panel':
      return `<div class="atlas-node atlas-panel atlas-panel--${part.fill}" ${attrs} style="${styleOf(node, [
        `border-width: ${px(part.width)}`,
        `border-radius: ${px(part.radius)}`,
      ])}"></div>`;
    case 'operator': {
      const offset = part.visualOffset ?? { x: 0, y: 0 };
      return `<div class="atlas-node atlas-operator" ${attrs} style="${styleOf(node, [
        ...fontStyle(part, part.measurement),
      ])}"><span class="atlas-operator-glyph" style="transform: translate(${px(offset.x)}, ${px(offset.y)})">${part.operator === 'add' ? '+' : '×'}</span></div>`;
    }
    case 'badge':
      return `<div class="atlas-node atlas-badge atlas-badge--${part.tone}" ${attrs} style="${styleOf(node, [
        ...fontStyle(part, part.measurement),
        `border-radius: ${px(part.radius)}`,
      ])}">${escapeText(part.text)}</div>`;
    case 'note': {
      const body = [
        part.runs === undefined ? '' : `<span class="atlas-note">${runsHtml(part.runs)}</span>`,
        ...part.bullets.map((bullet, index) => {
          const measurement = part.measurement?.bullets[index];
          return `<span class="atlas-bullet" style="font-size: ${px(measurement?.fontSize ?? part.fontSize)}; font-weight: ${measurement?.weight ?? part.weight}">${runsHtml(bullet)}</span>`;
        }),
      ].join('');
      return `<div class="atlas-node atlas-text atlas-text--ink" ${attrs} style="${styleOf(node, [
        ...fontStyle(part, part.measurement?.text ?? part.measurement?.bullets[0]),
        `display: block`,
        `line-height: ${px(part.measurement?.text?.lineHeight ?? part.measurement?.bullets[0]?.lineHeight ?? part.lineHeight)}`,
      ])}">${body}</div>`;
    }
    case 'text': {
      const lineHeight = part.lineHeight === undefined ? [] : [`line-height: ${px(part.measurement?.lineHeight ?? part.lineHeight)}`];
      return `<div class="atlas-node atlas-text atlas-text--${part.tone} atlas-align--${part.align}" ${attrs} style="${styleOf(node, [
        ...fontStyle(part, part.measurement),
        ...lineHeight,
        ...(part.align === 'center' ? ['text-align: center'] : part.align === 'end' ? ['text-align: right'] : []),
      ])}">${runsBlock(part.runs)}</div>`;
    }
    case 'brace': {
      const width = Math.max(1, node.rect.width);
      const height = Math.max(1, node.rect.height);
      const path = bracePath(width, height);
      return `<div class="atlas-node atlas-brace" ${attrs} style="${styleOf(node, [])}"><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true" style="overflow: visible"><path d="${path}" fill="none" stroke="currentColor" stroke-width="${part.stroke}" stroke-linecap="round" /></svg></div>`;
    }
    case 'ellipsis': {
      const dots = `<i style="width: ${px(part.dot)}; height: ${px(part.dot)}"></i>`.repeat(3);
      return `<div class="atlas-node atlas-ellipsis" ${attrs} style="${styleOf(node, [`gap: ${px(part.gap)}`])}">${dots}</div>`;
    }
    case 'none':
      return undefined;
    default: {
      const _exhaustive: never = part;
      return _exhaustive;
    }
  }
}

function arrowMarker(tokens: DiagramTokens): string {
  const marker = ARROW_MARKER;
  const path = marker.path
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
    .join(' ');
  return `<marker id="atlas-arrow-ink" viewBox="0 0 ${marker.viewBox.width} ${marker.viewBox.height}" refX="${marker.ref.x}" refY="${marker.ref.y}" markerWidth="${marker.width}" markerHeight="${marker.height}" markerUnits="userSpaceOnUse" orient="auto"><path d="${path} Z" fill="${escapeText(tokens.ink)}" /></marker>`;
}

function detailPanelRects(placed: PlacedDiagram, doc: DiagramDoc, tokens: DiagramTokens): string {
  return placed.nodes.flatMap((node) => {
    const part = node.part;
    if (part.paint !== 'panel' || !part.dashed) return [];
    const accent = part.stroke === 'accent';
    const dash = part.dash;
    const fill = part.fill === 'none' ? 'none' : tokens.panel.neutral;
    return [`<rect data-key="${escapeText(node.key)}" data-id="${escapeText(node.id)}" data-kind="${node.kind}" x="${node.rect.x}" y="${node.rect.y}" width="${node.rect.width}" height="${node.rect.height}" rx="${part.radius}" fill="${escapeText(fill)}" stroke="${escapeText(accent ? doc.palette.accent : tokens.ink)}" stroke-width="${part.width}" stroke-dasharray="${dash.join(' ')}" stroke-linecap="butt" stroke-linejoin="miter" />`];
  }).join('');
}

function renderSvg(placed: PlacedDiagram, doc: DiagramDoc, tokens: DiagramTokens): string {
  const paths = placed.wires.map((wire) => {
    const commands = wire.points
      .map((entry, index) => `${index === 0 ? 'M' : 'L'} ${Math.round(entry.x)} ${Math.round(entry.y)}`)
      .join(' ');
    const arrow = wire.markerTip !== undefined
      ? ' marker-end="url(#atlas-arrow-ink)"'
      : '';
    return `<path class="atlas-wire atlas-wire--${wire.kind}${wire.accent === true ? ' atlas-wire--accent' : ''}" data-from="${escapeText(wire.from)}" data-to="${escapeText(wire.to)}" d="${commands}"${arrow} />`;
  });

  return `<svg class="atlas-wires" xmlns="http://www.w3.org/2000/svg" width="${placed.width}" height="${placed.height}" viewBox="0 0 ${placed.width} ${placed.height}" role="presentation" aria-hidden="true"><defs>${arrowMarker(tokens)}</defs>${detailPanelRects(placed, doc, tokens)}${paths.join('')}</svg>`;
}

function renderDocument(
  doc: DiagramDoc,
  placed: PlacedDiagram,
  tokens: DiagramTokens,
): string {
  const panels = placed.nodes
    .filter((node) => node.part.paint === 'panel' && !node.part.dashed)
    .map((node, index) => ({ node, index }))
    .sort((a, b) => a.node.path.split('.').length - b.node.path.split('.').length || a.index - b.index)
    .map(({ node }) => node);
  const content = placed.nodes.filter((node) => node.part.paint !== 'panel');
  const nodes = [...panels, ...content]
    .map((node) => renderNode(node))
    .filter((markup): markup is string => markup !== undefined);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeText(plainText(doc.title))}</title>
    <style>${stylesheet(doc, tokens)}</style>
  </head>
  <body>
    <main class="atlas" style="width: ${px(placed.width)}; height: ${px(placed.height)}" data-spec="${doc.spec}">
      ${renderSvg(placed, doc, tokens)}
      ${nodes.join('\n      ')}
    </main>
  </body>
</html>
`;
}

/**
 * Place, check, and render a document.
 *
 * Throws {DiagramError} when a geometry check fails; the error carries every
 * finding. On success {diagnostics} is empty and the document is standalone:
 * one HTML file with no external stylesheet, script, or font file.
 */
export function renderDiagram(doc: DiagramDoc, options: RenderOptions = {}): RenderedDiagram {
  const tokens = checkedTokens(options.tokens ?? tokensFromTheme(options.theme ?? diagramTheme));
  const metrics = options.metrics ?? metricsFromTokens(tokens);
  const placed = layoutDiagram(doc, metrics);
  const diagnostics: readonly Diagnostic[] = checkPlaced(placed, metrics);
  reject(diagnostics);
  return { html: renderDocument(doc, placed, tokens), placed, diagnostics };
}
