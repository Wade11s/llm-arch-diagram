import type {
  BoxTone,
  MeasuredNote,
  MeasuredText,
  PlacedPart,
  RichText,
  Size,
  TextWeight,
} from './model.ts';
import { advanceOf, measureRichText, TEXT_GLYPH_INK, TEXT_UNITS_PER_EM } from './text-width.ts';

export interface BaseComponent<P extends PlacedPart = PlacedPart> {
  readonly part: P;
  readonly intrinsic: Size;
}

export interface BoxSpec {
  readonly tone: BoxTone;
  readonly align: 'center' | 'start';
  readonly runs: RichText;
  readonly fontSize: number;
  readonly weight: TextWeight;
  readonly lineHeight: number;
  readonly inset: number;
  readonly radius: number;
  readonly border: number;
  readonly measurement: MeasuredText;
}

export function baseBox(spec: BoxSpec): BaseComponent<Extract<PlacedPart, { paint: 'box' }>> {
  const part = {
    paint: 'box' as const,
    tone: spec.tone,
    align: spec.align,
    runs: spec.runs,
    fontSize: spec.fontSize,
    weight: spec.weight,
    lineHeight: spec.lineHeight,
    measurement: spec.measurement,
    inset: spec.inset,
    radius: spec.radius,
  };
  return {
    part,
    intrinsic: {
      width: Math.max(...spec.measurement.lines) + 2 * (spec.inset + spec.border),
      height: spec.measurement.count * spec.lineHeight + 2 * spec.border,
    },
  };
}

export interface TextSpec {
  readonly runs: RichText;
  readonly tone: 'ink' | 'muted' | 'accent' | 'title';
  readonly align: 'start' | 'center' | 'end';
  readonly fontSize: number;
  readonly weight: TextWeight;
  readonly lineHeight: number;
  readonly measurement?: MeasuredText;
}

export function baseText(spec: TextSpec): BaseComponent<Extract<PlacedPart, { paint: 'text' }>> {
  const measurement = spec.measurement ?? measureRichText(spec.runs, spec.fontSize, spec.weight, spec.lineHeight);
  return {
    part: { paint: 'text' as const, ...spec, measurement },
    intrinsic: {
      width: Math.max(...measurement.lines),
      height: measurement.count * spec.lineHeight,
    },
  };
}

export interface NoteSpec {
  readonly runs?: import('./model.ts').RichText;
  readonly bullets: readonly RichText[];
  readonly fontSize: number;
  readonly weight: TextWeight;
  readonly lineHeight: number;
  readonly measurement: MeasuredNote;
}

export function baseNote(spec: NoteSpec): BaseComponent<Extract<PlacedPart, { paint: 'note' }>> {
  const text = spec.measurement.text;
  const measurements = [text, ...spec.measurement.bullets].filter(
    (measurement): measurement is MeasuredText => measurement !== undefined,
  );
  const width = measurements.length === 0
    ? 0
    : Math.max(...measurements.flatMap((measurement) => measurement.lines));
  const textHeight = text === undefined ? 0 : text.count * spec.lineHeight;
  const bulletHeight = spec.measurement.bullets.reduce(
    (sum, bullet) => sum + bullet.count * spec.lineHeight + 4,
    0,
  );
  return {
    part: { paint: 'note' as const, ...spec },
    intrinsic: { width, height: textHeight + bulletHeight + 4 },
  };
}

type PanelSpec = {
  readonly fill: 'outer' | 'repeat' | 'detail' | 'none';
  readonly stroke: 'ink' | 'accent';
  readonly radius: number;
  readonly width: number;
  readonly intrinsic: Size;
} & (
  | { readonly dashed: true; readonly dash: readonly number[] }
  | { readonly dashed: false; readonly dash?: never }
);

export function basePanel(spec: PanelSpec): BaseComponent<Extract<PlacedPart, { paint: 'panel' }>> {
  const { intrinsic: _intrinsic, ...part } = spec;
  return { part: { paint: 'panel' as const, ...part }, intrinsic: spec.intrinsic };
}

export interface BadgeSpec {
  readonly text: string;
  readonly tone: 'ink' | 'accent';
  readonly fontSize: number;
  readonly weight: TextWeight;
  readonly radius: number;
  readonly measurement: MeasuredText;
}

export function baseBadge(spec: BadgeSpec): BaseComponent<Extract<PlacedPart, { paint: 'badge' }>> {
  return {
    part: { paint: 'badge' as const, ...spec },
    intrinsic: {
      width: Math.max(...spec.measurement.lines),
      height: spec.measurement.count * (spec.measurement.lineHeight ?? spec.fontSize),
    },
  };
}

export function baseOperator(
  operator: 'add' | 'multiply',
  size: number,
  fontSize: number,
  weight: TextWeight = 400,
): BaseComponent<Extract<PlacedPart, { paint: 'operator' }>> {
  const glyph = operator === 'add' ? '+' : '×';
  const measurement = measureRichText([glyph], fontSize, weight, fontSize);
  const line = measurement.lineBoxes?.[0];
  if (line === undefined) throw new Error('llm-arch-diagram: operator line measurement is missing');
  const ink = TEXT_GLYPH_INK[glyph];
  const scale = fontSize / TEXT_UNITS_PER_EM;
  const advance = advanceOf(glyph, weight) * scale;
  const visualCenter = {
    x: ((ink.right - ink.left) * scale) / 2,
    y: line.baseline + ((ink.descent - ink.ascent) * scale) / 2,
  };
  const visualOffset = {
    x: advance / 2 - visualCenter.x,
    y: fontSize / 2 - visualCenter.y,
  };
  return {
    part: { paint: 'operator', operator, fontSize, weight, measurement, visualCenter, visualOffset },
    intrinsic: { width: size, height: size },
  };
}

export function baseBrace(
  width: number,
  height: number,
  path: string,
  units: { readonly width: number; readonly height: number },
): BaseComponent<Extract<PlacedPart, { paint: 'brace' }>> {
  return { part: { paint: 'brace', path, units }, intrinsic: { width, height } };
}

export function ellipsisWidth(dot: number, gap: number): number {
  return 3 * dot + 2 * gap;
}

export function baseEllipsis(
  dot: number,
  gap: number,
): BaseComponent<Extract<PlacedPart, { paint: 'ellipsis' }>> {
  return {
    part: { paint: 'ellipsis', dot, gap },
    intrinsic: { width: ellipsisWidth(dot, gap), height: dot },
  };
}

export function baseNone(): BaseComponent<Extract<PlacedPart, { paint: 'none' }>> {
  return { part: { paint: 'none' }, intrinsic: { width: 0, height: 0 } };
}
