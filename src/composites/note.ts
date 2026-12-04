import type {
  MeasuredNote,
  MeasuredText,
  Metrics,
  Note,
  Point,
  Rect,
  RichText,
  TextWeight,
} from '../model.ts';
import {
  axisOf,
  bottom,
  crosses,
  left,
  rect,
  right,
  segmentEntersRect,
} from '../geometry.ts';
import { centeredOrigin, snappedCenterOf } from '../relations.ts';
import { advanceOf, measureRichText, TEXT_UNITS_PER_EM } from '../text-width.ts';

const NOTE_COLUMN = 560;

export interface NoteBox {
  readonly width: number;
  readonly height: number;
  readonly runs?: RichText;
  readonly bullets: readonly RichText[];
  readonly measurement: MeasuredNote;
}

interface WrappedText {
  readonly text: RichText;
  readonly widths: readonly number[];
  readonly count: number;
  readonly measured: MeasuredText;
}

function wrap(
  runs: RichText,
  fontSize: number,
  weight: TextWeight,
  columnCap: number | undefined,
  lineHeight: number,
): WrappedText {
  const atom = (text: string): number => advanceOf(text, weight);
  const capUnits = columnCap === undefined ? undefined : (columnCap * TEXT_UNITS_PER_EM) / fontSize;
  const lines: RichText[] = [];
  let line: (string | { readonly em: string } | { readonly br: true })[] = [];
  let width = 0;
  const widths: number[] = [];

  const finish = (): void => {
    let last = line[line.length - 1];
    while (typeof last === 'string' && last.trim() === '' && line.length > 1) {
      line.pop();
      last = line[line.length - 1];
    }
    widths.push(Math.ceil((width * fontSize) / TEXT_UNITS_PER_EM));
    lines.push(line);
    line = [];
    width = 0;
  };

  for (const run of runs) {
    if (typeof run !== 'string') {
      if ('br' in run) {
        finish();
        continue;
      }
      const measured = atom(run.em);
      if (capUnits !== undefined && width + measured > capUnits && line.length > 0) finish();
      line.push(run);
      width += measured;
      continue;
    }
    for (const word of run.match(/\s+|\S+/g) ?? []) {
      const measured = atom(word);
      if (word.trim() === '') {
        if (line.length > 0) {
          line.push(word);
          width += measured;
        }
        continue;
      }
      if (capUnits !== undefined && width + measured > capUnits && line.length > 0) finish();
      line.push(word);
      width += measured;
    }
  }
  if (line.length > 0 || lines.length === 0) finish();

  const text: RichText = lines.flatMap((content, index) =>
    index === 0 ? content : [{ br: true } as const, ...content],
  );
  const measured = measureRichText(text, fontSize, weight, lineHeight);
  return { text, widths: measured.lines, count: measured.count, measured };
}

export function measureNote(note: Note, metrics: Metrics): NoteBox {
  const columnCap = note.bullets === undefined ? undefined : NOTE_COLUMN;
  const text = note.text === undefined
    ? undefined
    : wrap(note.text, metrics.type.note, 700, columnCap, metrics.type.line);
  const bullets = (note.bullets ?? []).map((bullet) =>
    wrap(['• ', ...bullet], metrics.type.bullet, 400, columnCap, metrics.type.line)
  );
  const widths = [
    ...(text === undefined ? [] : text.widths),
    ...bullets.flatMap((bullet) => bullet.widths),
  ];
  const width = Math.max(...widths, 40) + 12;
  const textHeight = text === undefined ? 0 : text.count * metrics.type.line;
  const bulletHeight = bullets.reduce(
    (sum, bullet) => sum + bullet.count * metrics.type.line + 4,
    0,
  );
  return {
    width,
    height: textHeight + bulletHeight + 4,
    ...(text !== undefined ? { runs: text.text } : {}),
    bullets: bullets.map((bullet) => bullet.text),
    measurement: {
      ...(text !== undefined ? { text: text.measured } : {}),
      bullets: bullets.map((bullet) => bullet.measured),
    },
  };
}

function aligned(note: Note, anchor: Rect, width: number): number {
  switch (note.align) {
    case 'end':
      return Math.round(right(anchor) - width);
    case 'start':
      return Math.round(anchor.x);
    default:
      return centeredOrigin(axisOf(anchor), width);
  }
}

export function noteRect(
  note: Note,
  size: { readonly width: number; readonly height: number },
  anchor: Rect,
  outside: Rect,
  metrics: Metrics,
): Rect {
  const gap = metrics.gaps.note;
  const above = Math.round(anchor.y - metrics.gaps.band - size.height);
  const rightX = Math.round(right(outside) + gap);
  const leftX = Math.round(outside.x - gap - size.width);
  const belowY = Math.round(Math.max(bottom(anchor), bottom(outside)) + gap);
  const anchorRight = Math.round(right(anchor) + gap);
  const anchorLeft = Math.round(anchor.x - gap - size.width);

  switch (note.position) {
    case 'right':
      return rect(rightX, Math.round(bottom(anchor) + gap), size.width, size.height);
    case 'left':
      return rect(leftX, Math.round(bottom(anchor) + gap), size.width, size.height);
    case 'above-left':
      return rect(anchorLeft, above, size.width, size.height);
    case 'above':
      return rect(aligned(note, anchor, size.width), above, size.width, size.height);
    case 'above-right':
      return rect(note.align === 'end' ? rightX : anchorRight, above, size.width, size.height);
    case 'below-left':
      return rect(anchorLeft, belowY, size.width, size.height);
    case 'below':
      return rect(aligned(note, anchor, size.width), belowY, size.width, size.height);
    case 'below-right':
      return rect(
        note.align === 'end' ? Math.round(right(anchor) - size.width) : anchorRight,
        belowY,
        size.width,
        size.height,
      );
    default: {
      const exhaustive: never = note.position;
      return exhaustive;
    }
  }
}

export function avoidNote(
  candidate: Rect,
  within: (area: Rect) => Rect,
  upward: boolean,
  noteRects: readonly Rect[],
  solids: readonly Rect[],
  metrics: Metrics,
): Rect {
  let area = candidate;
  for (let attempt = 0; attempt < 12; attempt++) {
    const blockers = [...noteRects, ...solids].filter((other) => crosses(area, other));
    if (blockers.length === 0) return area;
    area = within({
      ...area,
      y: upward
        ? Math.round(Math.min(...blockers.map((other) => other.y)) - metrics.gaps.note - area.height)
        : Math.round(Math.max(...blockers.map(bottom)) + metrics.gaps.note),
    });
  }
  return area;
}

export interface NoteRoute {
  readonly source: Point;
  readonly target: Point;
  readonly via: readonly Point[];
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(value, high));
}

export function horizontalNoteRoute(
  note: Rect,
  anchor: Rect,
  east: boolean,
  blockers: readonly Rect[],
  gap: number,
): NoteRoute {
  const ideal = clamp(snappedCenterOf(note).y, anchor.y, bottom(anchor));
  const candidates = new Set<number>([ideal, anchor.y, bottom(anchor)]);
  for (const blocker of blockers) {
    candidates.add(clamp(blocker.y - gap, anchor.y, bottom(anchor)));
    candidates.add(clamp(bottom(blocker) + gap, anchor.y, bottom(anchor)));
  }
  const ordered = [...candidates].sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal) || a - b);
  let fallback: NoteRoute | undefined;

  for (const y of ordered) {
    const source = {
      x: east ? note.x : right(note),
      y: clamp(y, note.y + 8, bottom(note) - 8),
    };
    const target = { x: east ? right(anchor) : left(anchor), y };
    fallback ??= { source, target, via: [] };
    const directBlockers = blockers.filter((blocker) => segmentEntersRect(source, target, blocker));
    const routes: (readonly Point[])[] = [[]];
    for (const blocker of directBlockers) {
      const x = east ? right(blocker) + gap : blocker.x - gap;
      const sourceValid = east ? x < source.x : x > source.x;
      const targetValid = east ? x > target.x : x < target.x;
      if (sourceValid && targetValid) routes.push([{ x, y }]);
    }
    for (const via of routes) {
      const points = [source, ...via, target];
      let clear = true;
      for (let index = 1; index < points.length && clear; index++) {
        const start = points[index - 1];
        const end = points[index];
        if (start === undefined || end === undefined) continue;
        clear = !blockers.some((blocker) => segmentEntersRect(start, end, blocker));
      }
      if (clear) return { source, target, via };
    }
  }
  if (fallback !== undefined) return fallback;
  return {
    source: { x: east ? note.x : right(note), y: ideal },
    target: { x: east ? right(anchor) : left(anchor), y: ideal },
    via: [],
  };
}

export function verticalNoteRoute(
  note: Rect,
  anchor: Rect,
  south: boolean,
  blockers: readonly Rect[],
  gap: number,
): NoteRoute {
  const ideal = clamp(axisOf(anchor), anchor.x, right(anchor));
  const candidates = new Set<number>([ideal, anchor.x, right(anchor)]);
  for (const blocker of blockers) {
    candidates.add(clamp(blocker.x - gap, anchor.x, right(anchor)));
    candidates.add(clamp(right(blocker) + gap, anchor.x, right(anchor)));
  }
  const ordered = [...candidates].sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal) || a - b);
  let fallback: NoteRoute | undefined;

  for (const x of ordered) {
    const source = {
      x: clamp(x, note.x + 8, right(note) - 8),
      y: south ? note.y : bottom(note),
    };
    const target = { x, y: south ? bottom(anchor) : anchor.y };
    fallback ??= { source, target, via: [] };
    const directBlockers = blockers.filter((blocker) => segmentEntersRect(source, target, blocker));
    const routes: (readonly Point[])[] = [[]];
    for (const blocker of directBlockers) {
      const y = south ? blocker.y - gap : bottom(blocker) + gap;
      const sourceValid = south ? y < source.y : y > source.y;
      const targetValid = south ? y > target.y : y < target.y;
      if (sourceValid && targetValid) routes.push([{ x, y }]);
    }
    for (const via of routes) {
      const points = [source, ...via, target];
      let clear = true;
      for (let index = 1; index < points.length && clear; index++) {
        const start = points[index - 1];
        const end = points[index];
        if (start === undefined || end === undefined) continue;
        clear = !blockers.some((blocker) => segmentEntersRect(start, end, blocker));
      }
      if (clear) return { source, target, via };
    }
  }
  if (fallback !== undefined) return fallback;
  return {
    source: { x: ideal, y: south ? note.y : bottom(note) },
    target: { x: ideal, y: south ? bottom(anchor) : anchor.y },
    via: [],
  };
}
