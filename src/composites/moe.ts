import type { Metrics, MoE, Rect } from '../model.ts';
import { centeredOrigin } from '../relations.ts';
import { axisOf, rect, right } from '../geometry.ts';
import { ellipsisWidth } from '../base.ts';
import { roleRule } from './operation.ts';
import {
  MOE_EXPERT_GAP,
  MOE_EXPERT_MIN_WIDTH,
  MOE_EXPERT_Y_FROM_PANEL_TOP,
  MOE_PAD,
  MOE_ROUTER_Y_FROM_PANEL_TOP,
  detailPartWidth,
} from './detail.ts';
import type { BodyMeasurement } from './detail.ts';

export interface MoEPlacement {
  readonly sum: Rect;
  readonly shared: Rect;
  readonly routed: Rect;
  readonly router: Rect;
  readonly ellipsis: Rect;
}

export function moePlacement(
  body: MoE,
  origin: Rect,
  measurement: BodyMeasurement,
  metrics: Metrics,
): MoEPlacement {
  const expertWidth = Math.max(
    MOE_EXPERT_MIN_WIDTH,
    detailPartWidth(body.shared.label, metrics, measurement.parts.shared),
    detailPartWidth(body.routed.label, metrics, measurement.parts.routed),
  );
  const expertHeight = roleRule('expert').height;
  const sumSize = metrics.node.operator;
  const centerX = axisOf(origin);
  const sum = rect(centeredOrigin(centerX, sumSize), origin.y + 100, sumSize, sumSize);
  const shared = rect(origin.x + MOE_PAD, origin.y + MOE_EXPERT_Y_FROM_PANEL_TOP, expertWidth, expertHeight);
  const routed = rect(right(shared) + MOE_EXPERT_GAP, shared.y, expertWidth, expertHeight);
  const routerWidth = detailPartWidth(body.router.label, metrics, measurement.parts.router, 148);
  const router = rect(
    centeredOrigin(centerX, routerWidth),
    origin.y + MOE_ROUTER_Y_FROM_PANEL_TOP,
    routerWidth,
    roleRule('router').height,
  );
  const dots = metrics.node.ellipsis;
  const width = ellipsisWidth(dots.dot, dots.gap);
  return {
    sum,
    shared,
    routed,
    router,
    ellipsis: rect(
      centeredOrigin(centerX, width),
      shared.y + expertHeight + 50,
      width,
      dots.dot,
    ),
  };
}
