import type { Metrics, Rect, SwiGLU } from '../model.ts';
import { centeredOrigin, centerWithin } from '../relations.ts';
import { rect } from '../geometry.ts';
import {
  DETAIL_BODY_PAD,
  DETAIL_PART_HEIGHT,
  DETAIL_ROW_GAP,
  SWIGLU_GATE_GAP,
  SWIGLU_PAD,
  detailPartWidth,
} from './detail.ts';
import type { BodyMeasurement } from './detail.ts';

export interface SwiGLUPlacement {
  readonly output: Rect;
  readonly activation: Rect;
  readonly input: Rect;
  readonly gate: Rect;
  readonly multiply: Rect;
}

export function swigluPlacement(
  body: SwiGLU,
  origin: Rect,
  measurement: BodyMeasurement,
  metrics: Metrics,
): SwiGLUPlacement {
  const rowHeight = DETAIL_PART_HEIGHT;
  const leftWidth = Math.max(
    detailPartWidth(body.input.label, metrics, measurement.parts.input),
    detailPartWidth(body.activation.label, metrics, measurement.parts.activation),
    detailPartWidth(body.output.label, metrics, measurement.parts.output),
  );
  const gateWidth = detailPartWidth(body.gate.label, metrics, measurement.parts.gate);
  const leftX = origin.x + SWIGLU_PAD;
  const gateX = leftX + leftWidth + SWIGLU_GATE_GAP;
  const topRow = origin.y + DETAIL_BODY_PAD;
  const middleRow = topRow + rowHeight + DETAIL_ROW_GAP;
  const bottomRow = middleRow + rowHeight + DETAIL_ROW_GAP;
  const size = metrics.node.multiply;
  return {
    output: rect(leftX, topRow, leftWidth, rowHeight),
    activation: rect(leftX, middleRow, leftWidth, rowHeight),
    input: rect(leftX, bottomRow, leftWidth, rowHeight),
    gate: rect(gateX, middleRow, gateWidth, rowHeight),
    multiply: rect(
      centeredOrigin(leftX + leftWidth, size),
      centerWithin(topRow + rowHeight, DETAIL_ROW_GAP, size),
      size,
      size,
    ),
  };
}
