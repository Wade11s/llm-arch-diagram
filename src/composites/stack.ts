import type {
  Metrics,
  NodeId,
  PlacedNode,
  PlacedNodeKind,
  Rect,
  Stack,
} from '../model.ts';
import { baseBrace, basePanel, baseText } from '../base.ts';
import type { BaseComponent } from '../base.ts';
import { bottom, left, rect, right } from '../geometry.ts';
import { measureRichText } from '../text-width.ts';
import { BRACE_OUTLINE } from '../brace-outline.ts';
import { COMPONENT_RULES } from '../visual-rules.ts';

export interface CompositePlacement {
  readonly id: NodeId;
  readonly key: string;
  readonly path: string;
  readonly kind: PlacedNodeKind;
  readonly area: Rect;
  readonly component: BaseComponent;
}

export function stackPanel(
  stack: Stack,
  children: readonly PlacedNode[],
  contentBottom: number,
  top: number,
  axis: number,
  sides: ReadonlySet<string>,
  metrics: Metrics,
): { readonly panel: Rect; readonly component: BaseComponent; readonly laneX: number } {
  let half = 0;
  for (const node of children) {
    if (sides.has(node.key) || node.kind === 'decoration') continue;
    half = Math.max(
      half,
      Math.abs(left(node.rect) - axis),
      Math.abs(right(node.rect) - axis),
    );
  }
  const inset = stack.tier === 'outer' ? metrics.stack.insetOuter : metrics.stack.insetInner;
  const panelHalf = Math.max(half + inset, inset + 120);
  const panel = rect(
    axis - panelHalf,
    top,
    panelHalf * 2,
    contentBottom + metrics.stack.padBottom - top,
  );
  return {
    panel,
    component: basePanel({
      fill: stack.tier === 'outer' ? 'outer' : 'repeat',
      stroke: 'ink',
      dashed: false,
      radius: stack.tier === 'outer' ? metrics.panel.radius.outer : metrics.panel.radius.repeat,
      width: metrics.panel.border,
      intrinsic: { width: panel.width, height: panel.height },
    }),
    laneX: right(panel) - metrics.lane.residual,
  };
}

export function repeatPlacements(
  stack: Stack,
  panel: Rect,
  path: string,
  metrics: Metrics,
): readonly CompositePlacement[] {
  if (stack.repeat === undefined) return [];
  const { brace } = COMPONENT_RULES;
  const { countBottomOffset, countRightPastCusp } = COMPONENT_RULES.repeat;
  const braceArea = rect(
    left(panel) - brace.fromPanelCorner.left,
    bottom(panel) - brace.fromPanelCorner.above,
    brace.width,
    brace.height,
  );
  const placements: CompositePlacement[] = [];
  if (stack.repeat.label !== undefined) {
    const countHeight = Math.round(metrics.type.count * 1.2);
    const measured = measureRichText(stack.repeat.label, metrics.type.count, 700, countHeight);
    const countSlack = 12;
    const countWidth = Math.max(...measured.lines) + countSlack;
    placements.push({
      id: stack.id,
      key: `${stack.id}#count`,
      path: `${path}.repeat`,
      kind: 'decoration',
      area: rect(
        left(braceArea) + countRightPastCusp - (countWidth - countSlack),
        bottom(panel) - countHeight + countBottomOffset,
        countWidth,
        countHeight,
      ),
      component: baseText({
        runs: stack.repeat.label,
        tone: 'ink',
        align: 'start',
        fontSize: metrics.type.count,
        weight: 700,
        lineHeight: countHeight,
        measurement: measured,
      }),
    });
  }
  if (stack.repeat.brace === true) {
    placements.push({
      id: stack.id,
      key: `${stack.id}#brace`,
      path: `${path}.brace`,
      kind: 'decoration',
      area: braceArea,
      component: baseBrace(brace.width, brace.height, BRACE_OUTLINE.path, BRACE_OUTLINE.units),
    });
  }
  return placements;
}
