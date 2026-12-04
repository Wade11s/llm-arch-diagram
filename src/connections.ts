import type { Point, Rect } from './model.ts';
import { paintBounds, rect } from './geometry.ts';

export const ARROW_MARKER = {
  viewBox: { width: 20, height: 20 },
  ref: { x: 19, y: 10 },
  width: 21,
  height: 21,
  path: [{ x: 0, y: 0 }, { x: 20, y: 10 }, { x: 0, y: 20 }],
  tip: { x: 20, y: 10 },
} as const;

export interface ConnectionBounds {
  readonly layout: Rect;
  readonly paint: Rect;
  readonly markerTip?: Point;
}

function boundsOf(points: readonly Point[]): Rect {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return rect(x, y, Math.max(...xs) - x, Math.max(...ys) - y);
}

function finite(point: Point): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

export function connectionBounds(
  points: readonly Point[],
  hasMarker: boolean,
  stroke: number,
): ConnectionBounds | undefined {
  if (points.length < 2 || points.some((point) => !finite(point)) || !Number.isFinite(stroke)) {
    return undefined;
  }
  const layout = boundsOf(points);
  let paint = paintBounds(layout, {
    top: stroke / 2,
    right: stroke / 2,
    bottom: stroke / 2,
    left: stroke / 2,
  });
  if (!hasMarker) return { layout, paint };

  const end = points[points.length - 1]!;
  const previous = points[points.length - 2]!;
  const delta = { x: end.x - previous.x, y: end.y - previous.y };
  const length = Math.hypot(delta.x, delta.y);
  if (length === 0) return { layout, paint };
  const tangent = { x: delta.x / length, y: delta.y / length };
  const normal = { x: -tangent.y, y: tangent.x };
  const scale = ARROW_MARKER.width / ARROW_MARKER.viewBox.width;
  const markerPoint = (point: Point): Point => {
    const x = (point.x - ARROW_MARKER.ref.x) * scale;
    const y = (point.y - ARROW_MARKER.ref.y) * scale;
    return {
      x: end.x + tangent.x * x + normal.x * y,
      y: end.y + tangent.y * x + normal.y * y,
    };
  };
  const paintedMarker = ARROW_MARKER.path.map(markerPoint);
  const markerTip = markerPoint(ARROW_MARKER.tip);
  const markerBounds = boundsOf(paintedMarker);
  const left = Math.min(paint.x, markerBounds.x);
  const top = Math.min(paint.y, markerBounds.y);
  const right = Math.max(paint.x + paint.width, markerBounds.x + markerBounds.width);
  const bottom = Math.max(paint.y + paint.height, markerBounds.y + markerBounds.height);
  paint = rect(left, top, right - left, bottom - top);
  return { layout, paint, markerTip };
}
