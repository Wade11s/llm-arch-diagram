/**
 * The package-owned Astryx diagram theme and its token resolution.
 *
 * {diagramTheme} is a real Astryx theme: `defineTheme` extends the neutral
 * theme and overrides the documented tokens this package paints and measures
 * with. {tokensFromTheme} resolves a theme through `resolveThemeTokens`, the
 * server-safe Astryx helper, so the standalone renderer needs no React, DOM,
 * stylesheet, or gallery import.
 *
 * Paint and type come from Astryx tokens. Geometry comes from {Metrics}. Only
 * the type tokens cross that line: {metricsFromTokens} turns them into the type
 * block, so a theme that changes them deliberately moves rectangles and a theme
 * that changes only colours does not.
 */

import {defineTheme} from '@astryxdesign/core/theme';
import type {DefinedTheme} from '@astryxdesign/core/theme';
import {resolveThemeTokens} from '@astryxdesign/core/theme/tokens';
import {neutralTheme} from '@astryxdesign/theme-neutral';

import type {Accent, Metrics} from './model.ts';
import {DEFAULT_METRICS} from './metrics.ts';

/** The Astryx theme shape this package reads and returns. */
export type DiagramTheme = DefinedTheme;

/**
 * The diagram theme.
 *
 * The overridden tokens are the diagram's own paint and type: an ink darker
 * than text-primary, the two panel greys, the 3px stroke, the 14px node radius,
 * and the five type sizes the layout measures. Every other value comes from the
 * Astryx neutral theme. The renderer reads them back by name through
 * {tokensFromTheme}; no custom `--atlas-*` theme token exists.
 */
export const diagramTheme = defineTheme({
  name: 'atlas-diagram',
  extends: neutralTheme,
  tokens: {
    '--color-text-primary': '#0B1220',
    '--color-background-muted': '#E7EBEF',
    '--color-data-gray-2': '#CBD2DA',
    '--border-width': '3px',
    '--radius-container': '14px',
    '--radius-element': '8px',
    '--text-display-1-size': '64px',
    '--text-large-size': '22px',
    '--text-supporting-size': '18px',
    '--text-body-size': '22px',
    '--text-label-size': '20px',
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
  readonly accent: string;
  readonly palette: Readonly<Record<Accent, string>>;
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

/** The Astryx token each {DiagramTokens} paint or length field reads. */
const SOURCE = {
  font: '--font-family-body',
  ink: '--color-text-primary',
  surface: '--color-background-surface',
  muted: '--color-data-gray-1',
  onFill: '--color-on-accent',
  accent: '--color-info',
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
  accentBlue: '--color-data-categorical-blue',
  accentOrange: '--color-data-categorical-orange',
  accentGreen: '--color-data-categorical-green',
  accentPink: '--color-data-categorical-pink',
  accentCyan: '--color-data-categorical-cyan',
  accentRed: '--color-data-categorical-red',
  accentTeal: '--color-data-categorical-teal',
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
      throw new Error(`atlas-diagram: theme token ${name} did not resolve to a literal value`);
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
    accent: paint(SOURCE.accent),
    palette: {
      blue: paint(SOURCE.accentBlue),
      orange: paint(SOURCE.accentOrange),
      green: paint(SOURCE.accentGreen),
      pink: paint(SOURCE.accentPink),
      cyan: paint(SOURCE.accentCyan),
      red: paint(SOURCE.accentRed),
      teal: paint(SOURCE.accentTeal),
    },
    panel: {
      neutral: paint(SOURCE.panelNeutral),
      contrast: paint(SOURCE.panelContrast),
    },
    stroke: length(SOURCE.stroke, 3),
    radius: {
      node: length(SOURCE.radiusNode, 14),
      panel: length(SOURCE.radiusPanel, 28),
      badge: length(SOURCE.radiusBadge, 8),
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
