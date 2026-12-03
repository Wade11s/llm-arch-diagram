import type {
  Accent,
  DiagramDoc,
  Diagnostic,
  Metrics,
  PlacedDiagram,
  PlacedNode,
  PlacedPart,
  RenderedDiagram,
  RichText,
} from './model.ts';
import { layoutDiagram } from './layout.ts';
import { checkDocument, reject } from './check.ts';
import type { DiagramTheme, DiagramTokens } from './theme.ts';
import { diagramTheme, metricsFromTokens, mixWithWhite, tokensFromTheme } from './theme.ts';
import { fail } from './model.ts';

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

/** Markup and declaration delimiters a CSS value may never carry. */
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
    accent: checked('accent', tokens.accent),
    palette: {
      blue: checked('palette.blue', tokens.palette.blue),
      orange: checked('palette.orange', tokens.palette.orange),
      green: checked('palette.green', tokens.palette.green),
      pink: checked('palette.pink', tokens.palette.pink),
      cyan: checked('palette.cyan', tokens.palette.cyan),
      red: checked('palette.red', tokens.palette.red),
      teal: checked('palette.teal', tokens.palette.teal),
    },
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
 * One block wrapper around the runs of a node.
 *
 * Runs are inline content: a `<br>` ends a line and a space between two runs
 * stays a space. A flex parent would turn each run into its own box and collapse
 * both, so every node keeps its runs in exactly one block child.
 */
function runsBlock(runs: RichText): string {
  return `<div class="atlas-runs">${runsHtml(runs)}</div>`;
}

function plainText(runs: RichText): string {
  return runs
    .filter((run): run is string | { readonly em: string } => typeof run === 'string' || 'em' in run)
    .map((run) => (typeof run === 'string' ? run : run.em))
    .join('');
}

function stylesheet(doc: DiagramDoc, tokens: DiagramTokens, metrics: Metrics): string {
  const accent = tokens.palette[doc.accent] ?? tokens.accent;
  const accentSoft = mixWithWhite(accent, 0.86);
  return `
      :root {
        color-scheme: light;
        --atlas-ink: ${tokens.ink};
        --atlas-surface: ${tokens.surface};
        --atlas-muted: ${tokens.muted};
        --atlas-on-fill: ${tokens.onFill};
        --atlas-doc-accent: ${textOf(accent)};
        --atlas-doc-accent-soft: ${textOf(accentSoft)};
        --atlas-panel-neutral: ${tokens.panel.neutral};
        --atlas-panel-contrast: ${tokens.panel.contrast};
        --atlas-stroke: ${px(tokens.stroke)};
        --atlas-radius-node: ${px(tokens.radius.node)};
        --atlas-radius-panel: ${px(tokens.radius.panel)};
        --atlas-radius-badge: ${px(tokens.radius.badge)};
        --atlas-line: ${px(metrics.type.line)};
        --atlas-pad-x: ${px(metrics.panel.paddingX)};
        --atlas-font: ${tokens.font};
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        background: var(--atlas-surface);
        color: var(--atlas-ink);
        font-family: var(--atlas-font);
      }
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
        line-height: var(--atlas-line);
        white-space: normal;
      }
      .atlas-runs { display: block; }
      .atlas-node em {
        font-style: normal;
        font-weight: 700;
        color: var(--atlas-doc-accent);
      }
      .atlas-box--emphasis em { color: var(--atlas-doc-accent); }
      .atlas-text--accent em { color: inherit; }
      .atlas-align--center { justify-content: center; text-align: center; }
      .atlas-align--start { justify-content: flex-start; text-align: left; }
      .atlas-align--end { justify-content: flex-end; text-align: right; }
      .atlas-box {
        border: var(--atlas-stroke) solid var(--atlas-ink);
        border-radius: var(--atlas-radius-node);
        padding: 0 var(--atlas-pad-x);
      }
      .atlas-box--plain { background: var(--atlas-surface); color: var(--atlas-ink); }
      .atlas-box--muted { background: var(--atlas-muted); color: var(--atlas-ink); }
      .atlas-box--emphasis { background: var(--atlas-ink); color: var(--atlas-on-fill); }
      .atlas-panel {
        z-index: 0;
        border: var(--atlas-stroke) solid var(--atlas-ink);
        border-radius: var(--atlas-radius-panel);
      }
      .atlas-panel--neutral { background: var(--atlas-panel-neutral); }
      .atlas-panel--contrast { background: var(--atlas-panel-contrast); }
      .atlas-panel--accent {
        background: var(--atlas-doc-accent-soft);
        border-color: var(--atlas-doc-accent);
      }
      .atlas-panel--dashed { border-style: dashed; }
      .atlas-operator {
        justify-content: center;
        border: var(--atlas-stroke) solid var(--atlas-ink);
        border-radius: 999px;
        background: var(--atlas-surface);
        color: var(--atlas-ink);
      }
      .atlas-badge {
        justify-content: center;
        border-radius: var(--atlas-radius-badge);
        background: var(--atlas-ink);
        color: var(--atlas-on-fill);
        line-height: 1;
      }
      .atlas-badge--accent { background: var(--atlas-doc-accent); }
      .atlas-text { display: block; }
      .atlas-text--ink { color: var(--atlas-ink); }
      .atlas-text--muted { color: var(--atlas-panel-contrast); }
      .atlas-text--accent { color: var(--atlas-doc-accent); }
      .atlas-note { display: block; }
      .atlas-bullet { display: block; }
      .atlas-ellipsis { justify-content: center; color: var(--atlas-ink); }
      .atlas-brace { justify-content: center; }
      .atlas-brace svg { display: block; }
      .atlas-wire { fill: none; stroke-linecap: round; stroke-linejoin: round; }
      .atlas-wire--flow,
      .atlas-wire--residual,
      .atlas-wire--side,
      .atlas-wire--bus { stroke: var(--atlas-ink); }
      .atlas-wire--detail,
      .atlas-wire--note {
        stroke: var(--atlas-doc-accent);
        stroke-dasharray: 2 10;
      }
      .atlas-wire--bus { stroke-width: var(--atlas-stroke); }
      .atlas-wire--flow,
      .atlas-wire--residual,
      .atlas-wire--side,
      .atlas-wire--detail,
      .atlas-wire--note { stroke-width: var(--atlas-stroke); }
    `;
}

function textOf(value: string): string {
  return escapeText(value);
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

function fontStyle(part: { readonly fontSize: number; readonly weight: 400 | 700 }): string[] {
  return [`font-size: ${px(part.fontSize)}`, `font-weight: ${part.weight}`];
}

function renderNode(node: PlacedNode, metrics: Metrics): string | undefined {
  const part = node.part;
  const attrs = `data-key="${escapeText(node.key)}" data-id="${escapeText(node.id)}" data-kind="${node.kind}"`;

  switch (part.paint) {
    case 'box':
      return `<div class="atlas-node atlas-box atlas-box--${part.tone} atlas-align--${part.align}" ${attrs} style="${styleOf(node, [...fontStyle(part), `padding-inline: ${px(metrics.panel.paddingX)}`])}">${runsBlock(part.runs)}</div>`;
    case 'panel':
      return `<div class="atlas-node atlas-panel atlas-panel--${part.tone}${part.dashed ? ' atlas-panel--dashed' : ''}" ${attrs} style="${styleOf(node, [])}"></div>`;
    case 'operator':
      return `<div class="atlas-node atlas-operator" ${attrs} style="${styleOf(node, [`font-size: ${px(metrics.type.node)}`])}">${part.operator === 'add' ? '+' : '×'}</div>`;
    case 'badge':
      return `<div class="atlas-node atlas-badge${part.emphasis ? ' atlas-badge--accent' : ''}" ${attrs} style="${styleOf(node, fontStyle(part))}">${escapeText(part.text)}</div>`;
    case 'note': {
      const body = [
        part.runs === undefined ? '' : `<div class="atlas-note">${runsHtml(part.runs)}</div>`,
        ...part.bullets.map((bullet) => `<div class="atlas-bullet">• ${runsHtml(bullet)}</div>`),
      ].join('');
      return `<div class="atlas-node atlas-text atlas-text--ink" ${attrs} style="${styleOf(node, fontStyle(part))}">${body}</div>`;
    }
    case 'text': {
      const lineHeight =
        part.lineHeight === undefined
          ? []
          : [`line-height: ${px(part.lineHeight)}`];
      return `<div class="atlas-node atlas-text atlas-text--${part.tone} atlas-align--${part.align}" ${attrs} style="${styleOf(node, [...fontStyle(part), ...lineHeight])}">${runsBlock(part.runs)}</div>`;
    }
    case 'brace': {
      const width = Math.max(1, node.rect.width);
      const height = Math.max(1, node.rect.height);
      const half = Math.round(height / 2);
      const path = `M ${width} 0 Q 0 0 0 ${half} Q 0 ${height} ${width} ${height}`;
      return `<div class="atlas-node atlas-brace" ${attrs} style="${styleOf(node, [])}"><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-width="${metrics.type.node >= 20 ? 3 : 2}" stroke-linecap="round" /></svg></div>`;
    }
    case 'ellipsis':
      return `<div class="atlas-node atlas-ellipsis" ${attrs} style="${styleOf(node, [`font-size: ${px(metrics.type.node)}`])}">…</div>`;
    case 'none':
      return undefined;
    default: {
      const _exhaustive: never = part;
      return _exhaustive;
    }
  }
}

function arrowMarkers(tokens: DiagramTokens, accent: string): string {
  const marker = (id: string, colour: string): string =>
    `<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 Z" fill="${escapeText(colour)}" /></marker>`;
  return `<defs>${marker('atlas-arrow-ink', tokens.ink)}${marker('atlas-arrow-accent', accent)}</defs>`;
}

function renderSvg(placed: PlacedDiagram, tokens: DiagramTokens, accent: string): string {
  const paths = placed.wires.map((wire) => {
    const commands = wire.points
      .map((point, index) => `${index === 0 ? 'M' : 'L'} ${Math.round(point.x)} ${Math.round(point.y)}`)
      .join(' ');
    const marker =
      wire.kind === 'flow' || wire.kind === 'residual' || wire.kind === 'side'
        ? ' marker-end="url(#atlas-arrow-ink)"'
        : '';
    return `<path class="atlas-wire atlas-wire--${wire.kind}" data-from="${escapeText(wire.from)}" data-to="${escapeText(wire.to)}" d="${commands}"${marker} />`;
  });

  return `<svg class="atlas-wires" xmlns="http://www.w3.org/2000/svg" width="${placed.width}" height="${placed.height}" viewBox="0 0 ${placed.width} ${placed.height}" role="presentation" aria-hidden="true">${arrowMarkers(tokens, accent)}${paths.join('')}</svg>`;
}

function renderDocument(
  doc: DiagramDoc,
  placed: PlacedDiagram,
  tokens: DiagramTokens,
  metrics: Metrics,
): string {
  const accent = tokens.palette[doc.accent] ?? tokens.accent;
  const nodes = placed.nodes
    .map((node) => renderNode(node, metrics))
    .filter((markup): markup is string => markup !== undefined);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeText(plainText(doc.title))}</title>
    <style>${stylesheet(doc, tokens, metrics)}</style>
  </head>
  <body>
    <main class="atlas" style="width: ${px(placed.width)}; height: ${px(placed.height)}" data-accent="${doc.accent}">
      ${renderSvg(placed, tokens, accent)}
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
  const diagnostics: readonly Diagnostic[] = checkDocument(doc, placed, metrics);
  reject(diagnostics);
  return { html: renderDocument(doc, placed, tokens, metrics), placed, diagnostics };
}

/** The document accent a render will paint. */
export function accentColour(doc: DiagramDoc, tokens: DiagramTokens): string {
  const accent: Accent = doc.accent;
  return tokens.palette[accent] ?? tokens.accent;
}
