import type { Anchors, MeasuredText, PlacedPart, Rect } from './model.ts';
import { bottom, centerOf, right, snap } from './geometry.ts';
import { advanceOf, TEXT_UNITS_PER_EM } from './text-width.ts';

function textMeasurement(part: PlacedPart): MeasuredText | undefined {
  switch (part.paint) {
    case 'box':
    case 'text':
    case 'badge':
    case 'operator':
      return part.measurement;
    case 'note':
      return part.measurement?.text ?? part.measurement?.bullets[0];
    default:
      return undefined;
  }
}

export function anchorsOf(part: PlacedPart, area: Rect, paint: Rect): Anchors {
  const geometricCenter = centerOf(area);
  const measurement = textMeasurement(part);
  const firstLine = measurement?.lineBoxes?.[0];
  const centered = part.paint === 'box' || part.paint === 'badge' || part.paint === 'operator';
  const blockHeight = measurement === undefined
    ? 0
    : measurement.count * (measurement.lineHeight ?? measurement.fontSize);
  const baseline = firstLine === undefined
    ? undefined
    : area.y + (centered ? (area.height - blockHeight) / 2 : 0) + firstLine.baseline;

  let visualCenter;
  if (part.paint === 'operator' && part.visualCenter !== undefined) {
    const glyph = part.operator === 'add' ? '+' : '×';
    const advance = (advanceOf(glyph, part.weight) * part.fontSize) / TEXT_UNITS_PER_EM;
    visualCenter = {
      x: area.x + (area.width - advance) / 2 + part.visualCenter.x,
      y: area.y + (area.height - part.fontSize) / 2 + part.visualCenter.y,
    };
  }

  return {
    geometricCenter,
    alignmentCenter: {
      x: snap(geometricCenter.x, 'floor'),
      y: snap(geometricCenter.y, 'floor'),
    },
    paintCenter: centerOf(paint),
    ...(visualCenter === undefined ? {} : { visualCenter }),
    left: area.x,
    right: right(area),
    top: area.y,
    bottom: bottom(area),
    centerX: geometricCenter.x,
    centerY: geometricCenter.y,
    ...(baseline === undefined ? {} : { baseline }),
  };
}
