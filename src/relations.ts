import type { Point, Rect } from './model.ts';
import { centerOf, snap } from './geometry.ts';
import type { Rounding } from './geometry.ts';

export function centeredOrigin(
  center: number,
  size: number,
  rounding: Rounding = 'floor',
): number {
  return center - snap(size / 2, rounding);
}

export function centerWithin(
  origin: number,
  outer: number,
  inner: number,
  rounding: Rounding = 'floor',
): number {
  return origin + snap((outer - inner) / 2, rounding);
}

export function snappedCenterOf(area: Rect, rounding: Rounding = 'floor'): Point {
  const center = centerOf(area);
  return { x: snap(center.x, rounding), y: snap(center.y, rounding) };
}
