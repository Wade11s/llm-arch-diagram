/**
 * The package-owned Astryx diagram theme and its token resolution.
 *
 * The theme is an Astryx theme value: a name, the base it extends, and
 * `localTokens` of `--atlas-*` custom properties. An Astryx app can hand it to
 * `defineTheme`; this package resolves it without React, the DOM, or the
 * gallery. `tokensFromTheme` follows `resolveThemeTokens` semantics for the
 * light mode: a `var(--token)` reference is followed until a literal value is
 * reached, first inside the theme, then in the Astryx neutral base.
 *
 * Paint comes from the theme. Geometry comes from {Metrics}. Only the type
 * tokens cross that line: {metricsFromTokens} turns them into the type block, so
 * a theme that changes them deliberately moves rectangles and a theme that
 * changes only colours does not.
 */

import type { Accent, Metrics } from './model.ts';
import { DEFAULT_METRICS } from './metrics.ts';

/** The shape this package reads from an Astryx theme. */
export interface DiagramTheme {
  readonly name: string;
  readonly extends?: string;
  readonly localTokens: Readonly<Record<string, string>>;
}

/**
 * The Astryx neutral light values this theme references. They are the literal
 * end of every `var(--color-*)` chain in the default theme, so the standalone
 * renderer never needs the Astryx stylesheet.
 */
const NEUTRAL_LIGHT: Readonly<Record<string, string>> = {
  '--color-info': '#0074e2',
  '--color-on-accent': '#FFFFFF',
  '--color-background-surface': '#FFFFFF',
  '--color-text-primary': '#000000',
  '--color-text-secondary': '#445564',
  '--color-data-gray-1': '#F1F4F7',
  '--color-data-categorical-blue': '#0171E3',
  '--color-data-categorical-orange': '#EB6E00',
  '--color-data-categorical-green': '#0B991F',
  '--color-data-categorical-pink': '#F351C0',
  '--color-data-categorical-cyan': '#0171A4',
  '--color-data-categorical-red': '#F5394F',
  '--color-data-categorical-teal': '#08A3A3',
};

const FONT_STACK =
  'Figtree, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

/** The diagram theme. All values are literal or reach a literal in neutral. */
export const diagramTheme: DiagramTheme = {
  name: 'atlas-diagram',
  extends: 'neutral',
  localTokens: {
    '--atlas-ink': '#0B1220',
    '--atlas-surface': 'var(--color-background-surface)',
    '--atlas-muted': 'var(--color-data-gray-1)',
    '--atlas-on-fill': 'var(--color-on-accent)',
    '--atlas-accent': 'var(--color-info)',
    '--atlas-panel-neutral': '#E7EBEF',
    '--atlas-panel-contrast': '#CBD2DA',
    '--atlas-font': FONT_STACK,
    '--atlas-stroke': '3px',
    '--atlas-stroke-heavy': '5px',
    '--atlas-radius-node': '14px',
    '--atlas-radius-panel': '28px',
    '--atlas-radius-badge': '8px',
    '--atlas-type-title': '64px',
    '--atlas-type-node': '22px',
    '--atlas-type-badge': '18px',
    '--atlas-type-note': '22px',
    '--atlas-type-small': '20px',
    '--atlas-accent-blue': 'var(--color-data-categorical-blue)',
    '--atlas-accent-orange': 'var(--color-data-categorical-orange)',
    '--atlas-accent-green': 'var(--color-data-categorical-green)',
    '--atlas-accent-pink': 'var(--color-data-categorical-pink)',
    '--atlas-accent-cyan': 'var(--color-data-categorical-cyan)',
    '--atlas-accent-red': 'var(--color-data-categorical-red)',
    '--atlas-accent-teal': 'var(--color-data-categorical-teal)',
  },
};

/** Resolved paint and type values for the standalone renderer. */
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
  readonly strokeHeavy: number;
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

/** Fallbacks for a theme that omits a token the renderer needs. */
const FALLBACK: Readonly<Record<string, string>> = {
  '--atlas-ink': '#0B1220',
  '--atlas-surface': '#FFFFFF',
  '--atlas-muted': '#F1F4F7',
  '--atlas-on-fill': '#FFFFFF',
  '--atlas-accent': '#0074e2',
  '--atlas-panel-neutral': '#E7EBEF',
  '--atlas-panel-contrast': '#CBD2DA',
  '--atlas-font': FONT_STACK,
};

/**
 * Resolve a theme's tokens to literal values.
 *
 * A theme is a modification of {diagramTheme}, so a token it omits keeps the
 * package value. Unknown `var()` targets fall through to the fallback table and
 * cycles resolve to the fallback instead of looping, so a partial or hostile
 * theme still renders.
 */
export function tokensFromTheme(theme: DiagramTheme = diagramTheme): DiagramTokens {
  const merged: Record<string, string> = {
    ...NEUTRAL_LIGHT,
    ...diagramTheme.localTokens,
    ...theme.localTokens,
  };

  const resolve = (value: string, seen: ReadonlySet<string>): string | undefined => {
    const match = /^var\(\s*(--[A-Za-z0-9-]+)\s*(?:,\s*(.+?)\s*)?\)$/.exec(value);
    if (match === null) return value;
    const name = match[1] ?? '';
    const inline = match[2];
    if (seen.has(name)) return undefined;
    const next = merged[name];
    if (next === undefined) return inline;
    return resolve(next, new Set([...seen, name]));
  };

  const paint = (name: string): string => {
    const declared = merged[name];
    if (declared === undefined) return FALLBACK[name] ?? '#000000';
    return resolve(declared, new Set([name])) ?? FALLBACK[name] ?? '#000000';
  };

  const length = (name: string, fallback: number): number => {
    const value = paint(name);
    const parsed = Number(value.endsWith('px') ? value.slice(0, -2) : value);
    return Number.isFinite(parsed) ? Math.round(parsed) : fallback;
  };

  const type = DEFAULT_METRICS.type;

  return {
    mode: 'light',
    font: paint('--atlas-font'),
    ink: paint('--atlas-ink'),
    surface: paint('--atlas-surface'),
    muted: paint('--atlas-muted'),
    onFill: paint('--atlas-on-fill'),
    accent: paint('--atlas-accent'),
    palette: {
      blue: paint('--atlas-accent-blue'),
      orange: paint('--atlas-accent-orange'),
      green: paint('--atlas-accent-green'),
      pink: paint('--atlas-accent-pink'),
      cyan: paint('--atlas-accent-cyan'),
      red: paint('--atlas-accent-red'),
      teal: paint('--atlas-accent-teal'),
    },
    panel: {
      neutral: paint('--atlas-panel-neutral'),
      contrast: paint('--atlas-panel-contrast'),
    },
    stroke: length('--atlas-stroke', 3),
    strokeHeavy: length('--atlas-stroke-heavy', 5),
    radius: {
      node: length('--atlas-radius-node', 14),
      panel: length('--atlas-radius-panel', 28),
      badge: length('--atlas-radius-badge', 8),
    },
    type: {
      title: length('--atlas-type-title', type.title),
      node: length('--atlas-type-node', type.node),
      badge: length('--atlas-type-badge', type.badge),
      note: length('--atlas-type-note', type.note),
      small: length('--atlas-type-small', type.small),
    },
  };
}

/** Alias named for the Astryx API this mirrors. */
export const resolveThemeTokens = tokensFromTheme;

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
