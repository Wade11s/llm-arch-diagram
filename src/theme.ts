import {defineTheme} from '@astryxdesign/core/theme';
import type {DefinedTheme} from '@astryxdesign/core/theme';
import {resolveThemeTokens} from '@astryxdesign/core/theme/tokens';
import {neutralTheme} from '@astryxdesign/theme-neutral';

import type {Metrics} from './model.ts';
import {DEFAULT_METRICS} from './metrics.ts';

/** The Astryx theme shape this package reads and returns. */
export type DiagramTheme = DefinedTheme;

/** The reference scenes draw every label in the system stack. */
const SYSTEM_FONT_STACK = '-apple-system, "Helvetica Neue", Arial, sans-serif';

/**
 * The diagram theme.
 *
 * The overridden tokens are the diagram's own paint and type: ink, the outer
 * grey and the dark attention fill, the 5px stroke, the panel radii, and the
 * type sizes the layout measures. Every other value comes from the Astryx
 * neutral theme. The renderer reads them back by name through
 * {tokensFromTheme}; no custom `--atlas-*` theme token exists.
 */
export const diagramTheme = defineTheme({
  name: 'llm-arch-diagram',
  extends: neutralTheme,
  tokens: {
    '--font-family-body': SYSTEM_FONT_STACK,
    '--color-text-primary': '#000000',
    '--color-background-muted': '#D5D5D5',
    '--color-data-gray-2': '#5E5E5E',
    '--color-on-accent': '#FFFFFF',
    '--border-width': '5px',
    '--radius-container': '30px',
    '--radius-page': '40px',
    '--radius-element': '18px',
    '--text-display-1-size': '105px',
    '--text-large-size': '34px',
    '--text-supporting-size': '31px',
    '--text-body-size': '38px',
    '--text-label-size': '29px',
  },
});

/** Resolved paint, type, and length values for the standalone renderer. */
export interface DiagramTokens {
  readonly mode: 'light';
  readonly font: string;
  readonly ink: string;
  readonly surface: string;
  readonly muted: string;
  readonly onFill: string;
  readonly panel: {
    readonly neutral: string;
    readonly contrast: string;
  };
  readonly stroke: number;
  readonly radius: {
    readonly node: number;
    readonly panel: number;
    readonly badge: number;
  };
  readonly type: {
    readonly title: number;
    readonly node: number;
    readonly badge: number;
    readonly note: number;
    readonly small: number;
  };
}

const SOURCE = {
  font: '--font-family-body',
  ink: '--color-text-primary',
  surface: '--color-background-surface',
  muted: '--color-data-gray-1',
  onFill: '--color-on-accent',
  panelNeutral: '--color-background-muted',
  panelContrast: '--color-data-gray-2',
  stroke: '--border-width',
  radiusNode: '--radius-container',
  radiusPanel: '--radius-page',
  radiusBadge: '--radius-element',
  typeTitle: '--text-display-1-size',
  typeNode: '--text-large-size',
  typeBadge: '--text-supporting-size',
  typeNote: '--text-body-size',
  typeSmall: '--text-label-size',
} as const satisfies Record<string, string>;

/**
 * Resolve a theme's tokens to literal values.
 *
 * `resolveThemeTokens` follows every `var()` reference and evaluates the theme
 * functions Astryx emits, so the result is concrete text for one explicit mode.
 * Lengths arrive as `px` or `rem`; a rem is 16px, the same root the Astryx
 * stylesheet uses, and the value is rounded because geometry is integers.
 */
export function tokensFromTheme(theme: DiagramTheme = diagramTheme): DiagramTokens {
  const tokens = resolveThemeTokens(theme, {mode: 'light'});

  const paint = (name: string): string => {
    const value = tokens[name] ?? '';
    if (value.includes('var(')) {
      throw new Error(`llm-arch-diagram: theme token ${name} did not resolve to a literal value`);
    }
    return value;
  };

  const length = (name: string, fallback: number): number => {
    const value = paint(name).trim();
    const parsed = /^(-?\d+(?:\.\d+)?)(px|rem)?$/.exec(value);
    if (parsed === null) return fallback;
    const size = Number(parsed[1]);
    const px = parsed[2] === 'rem' ? size * 16 : size;
    return Number.isFinite(px) ? Math.round(px) : fallback;
  };

  const type = DEFAULT_METRICS.type;

  return {
    mode: 'light',
    font: paint(SOURCE.font),
    ink: paint(SOURCE.ink),
    surface: paint(SOURCE.surface),
    muted: paint(SOURCE.muted),
    onFill: paint(SOURCE.onFill),
    panel: {
      neutral: paint(SOURCE.panelNeutral),
      contrast: paint(SOURCE.panelContrast),
    },
    stroke: length(SOURCE.stroke, DEFAULT_METRICS.panel.border),
    radius: {
      node: length(SOURCE.radiusNode, type.node),
      panel: length(SOURCE.radiusPanel, type.node),
      badge: length(SOURCE.radiusBadge, DEFAULT_METRICS.panel.radius.badge),
    },
    type: {
      title: length(SOURCE.typeTitle, type.title),
      node: length(SOURCE.typeNode, type.node),
      badge: length(SOURCE.typeBadge, type.badge),
      note: length(SOURCE.typeNote, type.note),
      small: length(SOURCE.typeSmall, type.small),
    },
  };
}

/**
 * The diagram metrics for a token set.
 *
 * Paint-only changes leave every number identical. Type tokens scale the type
 * block, and the line heights keep the base ratio, so the rectangles change only
 * when the author meant them to.
 */
export function metricsFromTokens(
  tokens: DiagramTokens,
  base: Metrics = DEFAULT_METRICS,
): Metrics {
  const baseType = base.type;
  return {
    ...base,
    panel: { ...base.panel, border: tokens.stroke },
    type: {
      ...baseType,
      title: tokens.type.title,
      titleLine: Math.round((tokens.type.title * baseType.titleLine) / baseType.title),
      node: tokens.type.node,
      badge: tokens.type.badge,
      note: tokens.type.note,
      small: tokens.type.small,
      line: Math.round((tokens.type.node * baseType.line) / baseType.node),
    },
  };
}

/**
 * Mix a hex colour toward white. The result is a concrete `#rrggbb`, so the
 * standalone document needs no colour functions and renders the same bytes
 * everywhere.
 */
export function mixWithWhite(hex: string, amount: number): string {
  const parsed = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (parsed === null) return hex;
  const value = parsed[1] ?? '000000';
  const channels = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(value.slice(offset, offset + 2), 16);
    return Math.round(channel + (255 - channel) * amount);
  });
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}
