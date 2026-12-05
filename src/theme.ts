import type {Metrics} from './model.ts';
import {DEFAULT_METRICS} from './metrics.ts';

/** Paint, type, and length values for the standalone renderer. */
export interface DiagramTokens {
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

/**
 * The values the reference scenes are drawn with.
 *
 * Every entry is a literal, so one document renders the same bytes on every
 * machine. A caller that wants different paint or type passes its own table
 * built from this one.
 */
export const DEFAULT_TOKENS: DiagramTokens = Object.freeze({
  font: '-apple-system, "Helvetica Neue", Arial, sans-serif',
  ink: '#000000',
  surface: '#ffffff',
  muted: '#F1F4F7',
  onFill: '#FFFFFF',
  panel: Object.freeze({ neutral: '#D5D5D5', contrast: '#5E5E5E' }),
  stroke: 5,
  radius: Object.freeze({ node: 30, panel: 40, badge: 18 }),
  type: Object.freeze({ title: 105, node: 34, badge: 31, note: 38, small: 29 }),
});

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
