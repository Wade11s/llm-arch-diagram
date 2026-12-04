import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const FIXTURE = `${HERE}system-font-advances.json`;
const TARGET = `${HERE}../src/text-width.ts`;
const WEIGHTS = ['400', '700'] as const;

interface Fixture {
  readonly unitsPerEm: number;
  readonly fallbackAdvance: number;
  readonly metrics: Readonly<Record<string, { readonly ascent: number; readonly descent: number }>>;
  readonly glyphs: Readonly<Record<string, {
    readonly ascent: number;
    readonly descent: number;
    readonly left: number;
    readonly right: number;
  }>>;
  readonly weights: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

function renderTable(fixture: Fixture): string {
  return WEIGHTS.map((weight) => {
    const advances = fixture.weights[weight];
    if (advances === undefined) {
      throw new Error(`fixture has no ${weight} weight`);
    }
    const entries = Object.entries(advances)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([char, advance]) => {
        if (!Number.isInteger(advance) || advance < 0) {
          throw new Error(`advance for ${JSON.stringify(char)} must be a non-negative integer`);
        }
        return `    ${JSON.stringify(char)}: ${advance},`;
      });
    return `  ${weight}: {\n${entries.join('\n')}\n  },`;
  }).join('\n');
}

function renderMetrics(fixture: Fixture): string {
  return WEIGHTS.map((weight) => {
    const metrics = fixture.metrics[weight];
    if (metrics === undefined || !Number.isFinite(metrics.ascent) || !Number.isFinite(metrics.descent)) {
      throw new Error(`fixture has no finite ${weight} font metrics`);
    }
    return `  ${weight}: { ascent: ${metrics.ascent}, descent: ${metrics.descent} },`;
  }).join('\n');
}

function renderGlyphs(fixture: Fixture): string {
  return Object.entries(fixture.glyphs)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([glyph, metrics]) => {
      if (Object.values(metrics).some((value) => !Number.isFinite(value))) {
        throw new Error(`glyph ${JSON.stringify(glyph)} has non-finite metrics`);
      }
      return `  ${JSON.stringify(glyph)}: { ascent: ${metrics.ascent}, descent: ${metrics.descent}, left: ${metrics.left}, right: ${metrics.right} },`;
    })
    .join('\n');
}

function render(fixture: Fixture): string {
  return `import type { MeasuredText, RichText, TextWeight } from './model.ts';
export type { MeasuredText } from './model.ts';

/** Font units the advances are expressed in. */
export const TEXT_UNITS_PER_EM = ${fixture.unitsPerEm};

/** Advance assumed for a code point the table does not list. */
export const TEXT_FALLBACK_ADVANCE = ${fixture.fallbackAdvance};

/** Font-bounding-box metrics in font units, per weight. */
export const TEXT_FONT_METRICS = {
${renderMetrics(fixture)}
} as const;

/** Actual ink bounds for operator glyphs in font units. */
export const TEXT_GLYPH_INK = {
${renderGlyphs(fixture)}
} as const;

/** Advance widths in font units, per weight. */
export const TEXT_ADVANCES: Readonly<
  Record<TextWeight, Readonly<Record<string, number>>>
> = {
${renderTable(fixture)}
};

/**
 * The advance a string occupies in font units. Every run is measured code point
 * by code point; an unlisted code point uses {TEXT_FALLBACK_ADVANCE}.
 */
export function advanceOf(text: string, weight: TextWeight = 400): number {
  const table = TEXT_ADVANCES[weight];
  let units = 0;
  for (const char of text) {
    units += table[char] ?? TEXT_FALLBACK_ADVANCE;
  }
  return units;
}

/** Rounded-up pixel width of one run at a font size. */
export function widthOf(text: string, fontSize: number, weight: TextWeight = 400): number {
  return Math.ceil((advanceOf(text, weight) * fontSize) / TEXT_UNITS_PER_EM);
}

/**
 * Measure rich text the way the renderer lays it out: a \`br\` run ends a line,
 * an \`em\` run inherits the surrounding weight, and every line is rounded up
 * independently. A trailing \`br\` closes the current line and opens no new one.
 */
export function measureRichText(
  runs: RichText,
  fontSize: number,
  weight: TextWeight = 400,
  lineHeight?: number,
): MeasuredText {
  const lines: number[] = [];
  let units = 0;
  let open = false;

  const endLine = (): void => {
    lines.push(Math.ceil((units * fontSize) / TEXT_UNITS_PER_EM));
    units = 0;
  };

  for (const run of runs) {
    if (typeof run === 'string') {
      units += advanceOf(run, weight);
      open = true;
      continue;
    }
    if ('br' in run) {
      endLine();
      open = false;
      continue;
    }
    units += advanceOf(run.em, weight);
    open = true;
  }
  if (open || lines.length === 0) endLine();

  const lineBoxes = lineHeight === undefined ? undefined : lines.map((width, index) => {
    const font = TEXT_FONT_METRICS[weight];
    const ascent = (font.ascent * fontSize) / TEXT_UNITS_PER_EM;
    const descent = (font.descent * fontSize) / TEXT_UNITS_PER_EM;
    const top = index * lineHeight;
    return {
      width,
      top,
      height: lineHeight,
      baseline: top + (lineHeight - ascent - descent) / 2 + ascent,
    };
  });
  return {
    fontSize,
    weight,
    lines,
    count: lines.length,
    ...(lineHeight === undefined ? {} : { lineHeight }),
    ...(lineBoxes === undefined ? {} : { lineBoxes }),
  };
}
`;
}

function main(): void {
  const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Fixture;
  const next = render(fixture);
  const check = process.argv.includes('--check');

  if (check) {
    const current = readFileSync(TARGET, 'utf8');
    if (current !== next) {
      console.error(`src/text-width.ts is stale: run \`bun run text-width\``);
      process.exit(1);
    }
    console.log('src/text-width.ts is up to date');
    return;
  }

  writeFileSync(TARGET, next);
  console.log(`wrote ${TARGET}`);
}

main();
