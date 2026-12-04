import type {
  MeasuredText,
  Metrics,
  Operation,
  OperationRole,
  Rect,
  RichText,
  TextWeight,
} from '../model.ts';
import { baseBox } from '../base.ts';
import type { BaseComponent } from '../base.ts';
import { centeredOrigin, centerWithin } from '../relations.ts';
import { left } from '../geometry.ts';
import { measureRichText } from '../text-width.ts';

export const WIDTH_SLACK = 8;

const PLAIN: TextWeight = 400;
const STRONG: TextWeight = 700;

export interface OperationVisualRule {
  readonly size: number;
  readonly weight: TextWeight;
  readonly height: number;
  readonly minWidth: number;
  readonly inset: number;
  readonly tone: 'plain' | 'muted' | 'dark' | 'accent';
  readonly expert: boolean;
}

const ROLES: Readonly<Record<OperationRole, OperationVisualRule>> = {
  io: { size: -2, weight: PLAIN, height: 63, minWidth: 255, inset: 24, tone: 'plain', expert: false },
  embedding: { size: 1, weight: PLAIN, height: 68, minWidth: 385, inset: 0, tone: 'plain', expert: false },
  norm: { size: 0, weight: PLAIN, height: 65, minWidth: 254, inset: 0, tone: 'plain', expert: false },
  attention: { size: 0, weight: PLAIN, height: 130, minWidth: 350, inset: 0, tone: 'dark', expert: false },
  ffn: { size: 0, weight: PLAIN, height: 63, minWidth: 254, inset: 20, tone: 'muted', expert: false },
  moe: { size: -2, weight: PLAIN, height: 61, minWidth: 254, inset: 20, tone: 'muted', expert: false },
  router: { size: -4, weight: PLAIN, height: 66, minWidth: 148, inset: 18, tone: 'accent', expert: true },
  expert: { size: -5, weight: PLAIN, height: 60, minWidth: 252, inset: 18, tone: 'muted', expert: true },
  output: { size: 0, weight: PLAIN, height: 63, minWidth: 255, inset: 0, tone: 'plain', expert: false },
  generic: { size: -2, weight: PLAIN, height: 65, minWidth: 255, inset: 24, tone: 'plain', expert: false },
  side: { size: 0, weight: PLAIN, height: 65, minWidth: 225, inset: 0, tone: 'plain', expert: false },
};

export function roleRule(role: OperationRole): OperationVisualRule {
  return ROLES[role];
}

function fontSize(role: OperationRole, metrics: Metrics): number {
  return metrics.type.node + ROLES[role].size;
}

function boxLineHeight(role: OperationRole, metrics: Metrics): number {
  return role === 'attention' ? metrics.node.attentionLine : fontSize(role, metrics);
}

export function measureBox(
  label: RichText,
  role: OperationRole,
  metrics: Metrics,
): MeasuredText {
  return measureRichText(
    label,
    fontSize(role, metrics),
    ROLES[role].weight,
    boxLineHeight(role, metrics),
  );
}

function boxWidth(
  role: OperationRole,
  metrics: Metrics,
  measured: MeasuredText,
): number {
  const style = ROLES[role];
  const widest = Math.max(...measured.lines);
  return Math.max(
    style.minWidth,
    widest + 2 * (style.inset + metrics.panel.border) + WIDTH_SLACK,
  );
}

export function boxComponent(
  label: RichText,
  role: OperationRole,
  measurement: MeasuredText,
  metrics: Metrics,
): BaseComponent {
  const style = ROLES[role];
  return baseBox({
    tone: style.tone,
    align: 'center',
    runs: label,
    fontSize: fontSize(role, metrics),
    weight: style.weight,
    lineHeight: boxLineHeight(role, metrics),
    measurement,
    inset: style.inset,
    radius: style.expert ? metrics.panel.radius.expert : metrics.panel.radius.node,
    border: metrics.panel.border,
  });
}

export interface OperationPlacement {
  readonly area: Rect;
  readonly component: BaseComponent;
  readonly side?: { readonly area: Rect; readonly component: BaseComponent };
}

export function operationPlacement(
  node: Operation,
  top: number,
  axis: number,
  metrics: Metrics,
): OperationPlacement {
  const measurement = measureBox(node.label, node.role, metrics);
  const width = boxWidth(node.role, metrics, measurement);
  const height = node.role === 'attention'
    ? measurement.count * metrics.node.attentionLine + metrics.node.attentionPad
    : ROLES[node.role].height + Math.max(0, measurement.count - 1) * boxLineHeight(node.role, metrics);
  const area = {
    x: centeredOrigin(axis, width),
    y: top,
    width,
    height,
  };
  const component = boxComponent(node.label, node.role, measurement, metrics);
  if (node.side === undefined) return { area, component };

  const sideMeasurement = measureBox(node.side.label, 'side', metrics);
  const sideWidth = boxWidth('side', metrics, sideMeasurement);
  const sideArea = {
    x: left(area) - metrics.gaps.side - sideWidth,
    y: centerWithin(area.y, area.height, ROLES.side.height),
    width: sideWidth,
    height: ROLES.side.height,
  };
  return {
    area,
    component,
    side: { area: sideArea, component: boxComponent(node.side.label, 'side', sideMeasurement, metrics) },
  };
}
