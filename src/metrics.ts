import type { Metrics } from './model.ts';

/**
 * The measured scene, in reference DOM pixels.
 *
 * The numbers come from the two reference scenes: a 2000px canvas whose main
 * axis is left of the canvas centre, an outer grey panel around a tinted repeat
 * panel, 60px of flow between stacked boxes, a residual lane inside the repeat
 * panel, and a right band that holds the details.
 */
export const DEFAULT_METRICS: Metrics = {
  canvas: { width: 2000, axis: 760, top: 250, left: 20, right: 20, bottom: 24 },
  node: {
    operator: 61,
    multiply: 54,
    badgeWidth: 54,
    badgeHeight: 52,
    ellipsis: { width: 82, dot: 11, gap: 19 },
    attentionLine: 40,
    attentionPad: 50,
    detailTitle: 46,
  },
  gaps: {
    flow: 60,
    block: 100,
    panel: 40,
    repeat: 150,
    detail: 60,
    note: 40,
    side: 64,
    badge: 4,
    band: 116,
    entrance: 88,
  },
  stack: { insetInner: 110, insetOuter: 125, padTop: 50, padBottom: 90 },
  panel: {
    border: 5,
    radius: { outer: 50, repeat: 65, detail: 40, node: 30, expert: 18, badge: 8 },
  },
  lane: { residual: 45 },
  type: {
    title: 105,
    titleLine: 134,
    node: 34,
    note: 38,
    bullet: 34,
    badge: 31,
    count: 44,
    small: 29,
    line: 40,
    strong: 700,
  },
};
