import type { RichText, TextWeight } from './model.ts';

/** Font units the advances are expressed in. */
export const FIGTREE_UNITS_PER_EM = 1000;

/** Advance assumed for a code point the table does not list. */
export const FIGTREE_FALLBACK_ADVANCE = 1000;

/** Advance widths in font units, per weight. */
export const TEXT_ADVANCES: Readonly<
  Record<TextWeight, Readonly<Record<string, number>>>
> = {
  400: {
    " ": 247,
    "!": 298,
    "\"": 320,
    "'": 200,
    "(": 352,
    ")": 352,
    "*": 481,
    "+": 623,
    ",": 226,
    "-": 417,
    ".": 208,
    "/": 389,
    "0": 641,
    "1": 413,
    "2": 559,
    "3": 544,
    "4": 621,
    "5": 575,
    "6": 566,
    "7": 537,
    "8": 614,
    "9": 566,
    ":": 253,
    "<": 623,
    "=": 623,
    ">": 623,
    "?": 504,
    "@": 989,
    "A": 677,
    "B": 611,
    "C": 721,
    "D": 688,
    "E": 592,
    "F": 543,
    "G": 760,
    "H": 751,
    "I": 271,
    "J": 515,
    "K": 610,
    "L": 520,
    "M": 846,
    "N": 774,
    "O": 776,
    "P": 579,
    "Q": 780,
    "R": 626,
    "S": 614,
    "T": 552,
    "U": 707,
    "V": 693,
    "W": 960,
    "X": 614,
    "Y": 604,
    "Z": 641,
    "[": 324,
    "]": 324,
    "_": 438,
    "a": 510,
    "b": 586,
    "c": 541,
    "d": 586,
    "e": 546,
    "f": 369,
    "g": 587,
    "h": 558,
    "i": 232,
    "j": 269,
    "k": 485,
    "l": 220,
    "m": 851,
    "n": 558,
    "o": 580,
    "p": 591,
    "q": 578,
    "r": 338,
    "s": 466,
    "t": 378,
    "u": 558,
    "v": 520,
    "w": 784,
    "x": 475,
    "y": 526,
    "z": 491,
    "·": 254,
    "×": 623,
    "–": 550,
    "—": 1100,
    "’": 181,
    "“": 330,
    "”": 330,
    "…": 613,
  },
  700: {
    " ": 238,
    "!": 312,
    "\"": 412,
    "'": 245,
    "(": 382,
    ")": 382,
    "*": 488,
    "+": 632,
    ",": 257,
    "-": 408,
    ".": 248,
    "/": 432,
    "0": 648,
    "1": 422,
    "2": 579,
    "3": 556,
    "4": 633,
    "5": 581,
    "6": 580,
    "7": 556,
    "8": 612,
    "9": 580,
    ":": 301,
    "<": 632,
    "=": 632,
    ">": 632,
    "?": 513,
    "@": 992,
    "A": 714,
    "B": 612,
    "C": 725,
    "D": 700,
    "E": 589,
    "F": 554,
    "G": 743,
    "H": 750,
    "I": 289,
    "J": 552,
    "K": 666,
    "L": 537,
    "M": 857,
    "N": 773,
    "O": 787,
    "P": 603,
    "Q": 789,
    "R": 645,
    "S": 607,
    "T": 584,
    "U": 704,
    "V": 722,
    "W": 985,
    "X": 679,
    "Y": 647,
    "Z": 632,
    "[": 344,
    "]": 344,
    "_": 434,
    "a": 533,
    "b": 596,
    "c": 546,
    "d": 595,
    "e": 554,
    "f": 393,
    "g": 601,
    "h": 570,
    "i": 262,
    "j": 291,
    "k": 538,
    "l": 246,
    "m": 872,
    "n": 568,
    "o": 581,
    "p": 601,
    "q": 592,
    "r": 379,
    "s": 466,
    "t": 402,
    "u": 568,
    "v": 556,
    "w": 835,
    "x": 536,
    "y": 576,
    "z": 477,
    "·": 260,
    "×": 632,
    "–": 550,
    "—": 1100,
    "’": 219,
    "“": 415,
    "”": 415,
    "…": 709,
  },
};

/**
 * The advance a string occupies in font units. Every run is measured code point
 * by code point; an unlisted code point uses {FIGTREE_FALLBACK_ADVANCE}.
 */
export function advanceOf(text: string, weight: TextWeight = 400): number {
  const table = TEXT_ADVANCES[weight];
  let units = 0;
  for (const char of text) {
    units += table[char] ?? FIGTREE_FALLBACK_ADVANCE;
  }
  return units;
}

/** Rounded-up pixel width of one run at a font size. */
export function widthOf(text: string, fontSize: number, weight: TextWeight = 400): number {
  return Math.ceil((advanceOf(text, weight) * fontSize) / FIGTREE_UNITS_PER_EM);
}

/** Measured rich text: one width per line, in pixels, and the line count. */
export interface MeasuredText {
  readonly lines: readonly number[];
  readonly count: number;
}

/**
 * Measure rich text the way the renderer lays it out: a `br` run ends a line,
 * an `em` run is measured at the strong weight, and every line is rounded up
 * independently. A trailing `br` closes the current line and opens no new one.
 */
export function measureRichText(
  runs: RichText,
  fontSize: number,
  weight: TextWeight = 400,
): MeasuredText {
  const lines: number[] = [];
  let units = 0;
  let open = false;

  const endLine = (): void => {
    lines.push(Math.ceil((units * fontSize) / FIGTREE_UNITS_PER_EM));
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
    units += advanceOf(run.em, 700);
    open = true;
  }
  if (open || lines.length === 0) endLine();

  return { lines, count: lines.length };
}
