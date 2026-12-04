import type { Point, Rect, Transform } from './model.ts';

export interface Outset {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export type FrameTransform = Transform;

export type Rounding = 'exact' | 'floor' | 'round' | 'ceil';

export const NO_OUTSET: Outset = { top: 0, right: 0, bottom: 0, left: 0 };
export const IDENTITY_TRANSFORM: FrameTransform = { x: 0, y: 0 };

export function rect(x: number, y: number, width: number, height: number): Rect {
  return { x, y, width, height };
}

export function left(area: Rect): number {
  return area.x;
}

export function right(area: Rect): number {
  return area.x + area.width;
}

export function bottom(area: Rect): number {
  return area.y + area.height;
}

export function snap(value: number, rounding: Rounding): number {
  switch (rounding) {
    case 'exact':
      return value;
    case 'floor':
      return Math.floor(value);
    case 'round':
      return Math.round(value);
    case 'ceil':
      return Math.ceil(value);
  }
}

export function centerOf(area: Rect): Point {
  return { x: area.x + area.width / 2, y: area.y + area.height / 2 };
}

/** The existing integer flow axis. Exact geometric centers use centerOf(). */
export function axisOf(area: Rect): number {
  return area.x + snap(area.width / 2, 'floor');
}

export function point(x: number, y: number, rounding: Rounding = 'round'): Point {
  return { x: snap(x, rounding), y: snap(y, rounding) };
}

export function crosses(first: Rect, second: Rect): boolean {
  return (
    Math.max(first.x, second.x) < Math.min(right(first), right(second)) &&
    Math.max(first.y, second.y) < Math.min(bottom(first), bottom(second))
  );
}

export function union(first: Rect, second: Rect): Rect {
  const x = Math.min(first.x, second.x);
  const y = Math.min(first.y, second.y);
  return rect(
    x,
    y,
    Math.max(right(first), right(second)) - x,
    Math.max(bottom(first), bottom(second)) - y,
  );
}

export function paintBounds(area: Rect, outset: Outset = NO_OUTSET): Rect {
  return rect(
    area.x - outset.left,
    area.y - outset.top,
    area.width + outset.left + outset.right,
    area.height + outset.top + outset.bottom,
  );
}

export function segmentEntersRect(start: Point, end: Point, area: Rect): boolean {
  const delta = { x: end.x - start.x, y: end.y - start.y };
  const p = [-delta.x, delta.x, -delta.y, delta.y];
  const q = [
    start.x - area.x,
    area.x + area.width - start.x,
    start.y - area.y,
    area.y + area.height - start.y,
  ];
  let enter = 0;
  let leave = 1;
  for (let index = 0; index < 4; index++) {
    const pi = p[index]!;
    const qi = q[index]!;
    if (pi === 0) {
      if (qi < 0) return false;
      continue;
    }
    const ratio = qi / pi;
    if (pi < 0) enter = Math.max(enter, ratio);
    else leave = Math.min(leave, ratio);
  }
  if (enter > leave) return false;
  const middle = (enter + leave) / 2;
  const x = start.x + delta.x * middle;
  const y = start.y + delta.y * middle;
  const epsilon = 1e-7;
  return (
    x > area.x + epsilon &&
    x < area.x + area.width - epsilon &&
    y > area.y + epsilon &&
    y < area.y + area.height - epsilon
  );
}

export function crossesAtInterior(a: Point, b: Point, c: Point, d: Point): boolean {
  const cross = (first: Point, second: Point): number => first.x * second.y - first.y * second.x;
  const subtract = (first: Point, second: Point): Point => ({ x: first.x - second.x, y: first.y - second.y });
  const ab = subtract(b, a);
  const cd = subtract(d, c);
  const ac = subtract(c, a);
  const ad = subtract(d, a);
  const ca = subtract(a, c);
  const cb = subtract(b, c);
  return (
    cross(ab, ac) * cross(ab, ad) < 0 &&
    cross(cd, ca) * cross(cd, cb) < 0
  );
}

export function segments(route: readonly Point[]): readonly [Point, Point][] {
  const pairs: [Point, Point][] = [];
  for (let index = 1; index < route.length; index++) {
    const start = route[index - 1];
    const end = route[index];
    if (start !== undefined && end !== undefined) pairs.push([start, end]);
  }
  return pairs;
}

/** True when two polylines cross away from their shared endpoints. */
export function routesCross(first: readonly Point[], second: readonly Point[]): boolean {
  return segments(first).some(([a, b]) =>
    segments(second).some(([c, d]) => crossesAtInterior(a, b, c, d)),
  );
}

/**
 * A route is clear when no segment enters a solid and no segment crosses
 * another route. Sharing an endpoint with another route is not a crossing.
 */
export function routeIsClear(
  route: readonly Point[],
  solids: readonly Rect[],
  others: readonly (readonly Point[])[],
): boolean {
  const pairs = segments(route);
  return pairs.every(([start, end]) =>
    !solids.some((solid) => segmentEntersRect(start, end, solid)),
  ) && others.every((other) => !routesCross(route, other));
}

export function translatePoint(value: Point, transform: FrameTransform): Point {
  return { x: value.x + transform.x, y: value.y + transform.y };
}

export function translateRect(value: Rect, transform: FrameTransform): Rect {
  return rect(value.x + transform.x, value.y + transform.y, value.width, value.height);
}

export function composeTransforms(
  parent: FrameTransform,
  local: FrameTransform,
): FrameTransform {
  return { x: parent.x + local.x, y: parent.y + local.y };
}
