import type {
  DetailBody,
  MeasuredText,
  Metrics,
  Point,
  Rect,
  RichText,
  Size,
  TextWeight,
} from '../model.ts';
import { baseBox } from '../base.ts';
import type { BaseComponent } from '../base.ts';
import { bottom, right } from '../geometry.ts';
import { measureRichText } from '../text-width.ts';
import { roleRule } from './operation.ts';

export const DETAIL_BODY_PAD = 42;
export const DETAIL_ROW_GAP = 84;
export const DETAIL_PART_HEIGHT = 66;
export const SWIGLU_PAD = 38;
export const SWIGLU_GATE_GAP = 24;
export const MOE_PAD = 18;
export const MOE_EXPERT_GAP = 112;
export const MOE_EXPERT_MIN_WIDTH = 252;
export const MOE_EXPERT_Y_FROM_PANEL_TOP = 270;
export const MOE_ROUTER_Y_FROM_PANEL_TOP = 504;

export interface BodyMeasurement {
  readonly parts: Readonly<Record<string, MeasuredText>>;
  readonly badges: Readonly<Record<string, MeasuredText>>;
}

export function measureDetailBody(body: DetailBody, metrics: Metrics): BodyMeasurement {
  const measurePart = (label: RichText): MeasuredText =>
    measureRichText(label, metrics.type.node - 4, 400, metrics.type.node - 4);
  if (body.kind === 'swiglu') {
    return {
      parts: {
        input: measurePart(body.input.label),
        activation: measurePart(body.activation.label),
        gate: measurePart(body.gate.label),
        output: measurePart(body.output.label),
      },
      badges: {},
    };
  }
  return {
    parts: {
      router: measurePart(body.router.label),
      shared: measurePart(body.shared.label),
      routed: measurePart(body.routed.label),
    },
    badges: {
      shared: measureRichText([body.shared.badge], metrics.type.badge, 700, metrics.type.badge),
      routed: measureRichText([body.routed.badge], metrics.type.badge, 700, metrics.type.badge),
    },
  };
}

export function detailPartWidth(
  label: RichText,
  metrics: Metrics,
  measured: MeasuredText,
  minimum = 200,
): number {
  return Math.max(minimum, Math.max(...measured.lines) + 2 * (20 + metrics.panel.border) + 8);
}

export function detailBodySize(
  body: DetailBody,
  measurement: BodyMeasurement,
  metrics: Metrics,
): Size {
  if (body.kind === 'swiglu') {
    const leftWidth = Math.max(
      detailPartWidth(body.input.label, metrics, measurement.parts.input),
      detailPartWidth(body.activation.label, metrics, measurement.parts.activation),
      detailPartWidth(body.output.label, metrics, measurement.parts.output),
    );
    const gateWidth = detailPartWidth(body.gate.label, metrics, measurement.parts.gate);
    return {
      width: SWIGLU_PAD * 2 + leftWidth + SWIGLU_GATE_GAP + gateWidth,
      height: DETAIL_BODY_PAD * 2 + 3 * DETAIL_PART_HEIGHT + 2 * DETAIL_ROW_GAP,
    };
  }
  const expert = Math.max(
    MOE_EXPERT_MIN_WIDTH,
    detailPartWidth(body.shared.label, metrics, measurement.parts.shared),
    detailPartWidth(body.routed.label, metrics, measurement.parts.routed),
  );
  return {
    width: MOE_PAD * 2 + expert * 2 + MOE_EXPERT_GAP,
    height: MOE_ROUTER_Y_FROM_PANEL_TOP + roleRule('router').height + 128,
  };
}

export function detailBox(
  label: RichText,
  tone: 'plain' | 'muted' | 'accent',
  expert: boolean,
  measurement: MeasuredText,
  metrics: Metrics,
): BaseComponent {
  return baseBox({
    tone,
    align: 'center',
    runs: label,
    fontSize: metrics.type.node - 4,
    weight: 400 satisfies TextWeight,
    lineHeight: metrics.type.node - 4,
    measurement,
    inset: expert ? 18 : 20,
    radius: expert ? metrics.panel.radius.expert : metrics.panel.radius.node,
    border: metrics.panel.border,
  });
}

/**
 * Fixed detours for a detail leader whose straight line would cross a note.
 * The first candidate passes over the note; the second also wraps around its
 * right side and underneath. Both leave the source along its port direction
 * and arrive at the target along the target port direction.
 */
export function detailDetours(
  from: Point,
  to: Point,
  avoid: Rect,
  gap: number,
): readonly (readonly Point[])[] {
  const dir = Math.sign(to.x - from.x) || 1;
  const over = avoid.y - gap;
  const under = bottom(avoid) + Math.round(gap / 2);
  const east = right(avoid) + Math.round(gap / 2);
  const startX = from.x + dir * gap;
  const endX = to.x - dir * gap;
  return [
    [
      { x: startX, y: from.y },
      { x: startX, y: over },
      { x: endX, y: over },
      { x: endX, y: to.y },
    ],
    [
      { x: startX, y: from.y },
      { x: startX, y: over },
      { x: east, y: over },
      { x: east, y: under },
      { x: endX, y: under },
      { x: endX, y: to.y },
    ],
  ];
}
