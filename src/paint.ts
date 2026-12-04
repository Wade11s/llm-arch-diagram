import type { PlacedPart, Rect } from './model.ts';
import { rect, right } from './geometry.ts';

function measuredWidth(part: PlacedPart): number | undefined {
  switch (part.paint) {
    case 'box':
    case 'text':
    case 'badge':
      return part.measurement === undefined ? undefined : Math.max(...part.measurement.lines);
    case 'note': {
      const measurements = [
        ...(part.measurement?.text === undefined ? [] : [part.measurement.text]),
        ...(part.measurement?.bullets ?? []),
      ];
      return measurements.length === 0
        ? undefined
        : Math.max(...measurements.flatMap((measurement) => measurement.lines));
    }
    default:
      return undefined;
  }
}

export function paintBoundsOf(part: PlacedPart, area: Rect): Rect {
  if (part.paint === 'text') {
    const width = Math.min(area.width, measuredWidth(part) ?? area.width);
    const lineHeight = part.measurement?.lineHeight ?? part.lineHeight ?? 0;
    const height = Math.min(area.height, (part.measurement?.count ?? 0) * lineHeight);
    const x = part.align === 'center'
      ? area.x + (area.width - width) / 2
      : part.align === 'end'
        ? right(area) - width
        : area.x;
    return rect(x, area.y, width, height);
  }
  if (part.paint === 'note') {
    return rect(area.x, area.y, Math.min(area.width, measuredWidth(part) ?? area.width), area.height);
  }
  return area;
}
