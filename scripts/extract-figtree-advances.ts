/**
 * Provenance for {scripts/figtree-advances.json}.
 *
 * Reads the advance widths out of the Figtree woff2 files Astryx ships, so the
 * checked-in fixture can be re-derived instead of trusted. It is not part of the
 * build: the generator and the tests read the JSON only.
 *
 * Run: `bun scripts/extract-figtree-advances.ts [font-directory]`.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';

const HERE = fileURLToPath(new URL('.', import.meta.url));

const DEFAULT_FONT_DIR =
  `${HERE}../../node_modules/@astryxdesign/theme-neutral/fonts/`;

const CHARSET =
  " !\"'()*+,-./0123456789:<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[]_abcdefghijklmnopqrstuvwxyz–—…’“”×·";

const TAGS = [
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm',
  'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern',
  'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC',
  'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar',
  'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty',
  'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat',
  'Gloc', 'Feat', 'Sill',
];

function u16(bytes: Uint8Array, at: number): number {
  return ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
}

function u32(bytes: Uint8Array, at: number): number {
  return (
    (((bytes[at] ?? 0) << 24) |
      ((bytes[at + 1] ?? 0) << 16) |
      ((bytes[at + 2] ?? 0) << 8) |
      (bytes[at + 3] ?? 0)) >>>
    0
  );
}

interface Cursor {
  at: number;
}

function base128(bytes: Uint8Array, cursor: Cursor): number {
  let value = 0;
  for (let index = 0; index < 5; index++) {
    const byte = bytes[cursor.at++] ?? 0;
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) return value;
  }
  throw new Error('malformed base-128 value');
}

interface TableEntry {
  readonly tag: string;
  readonly originalLength: number;
  readonly transformLength: number | undefined;
}

/** Read the uncompressed per-table payloads out of a woff2 file. */
function readWoff2(path: string): Readonly<Record<string, Uint8Array>> {
  const bytes = new Uint8Array(readFileSync(path));
  if (String.fromCharCode(...bytes.slice(0, 4)) !== 'wOF2') {
    throw new Error(`${path} is not a woff2 file`);
  }
  const numTables = u16(bytes, 12);
  const compressedSize = u32(bytes, 20);
  const cursor: Cursor = { at: 48 };
  const entries: TableEntry[] = [];

  for (let index = 0; index < numTables; index++) {
    const flags = bytes[cursor.at++] ?? 0;
    const tagIndex = flags & 0x3f;
    const transform = (flags >> 6) & 0x03;
    let tag: string;
    if (tagIndex === 63) {
      tag = String.fromCharCode(...bytes.slice(cursor.at, cursor.at + 4));
      cursor.at += 4;
    } else {
      tag = TAGS[tagIndex] ?? '';
    }
    const originalLength = base128(bytes, cursor);
    const transformed = tag === 'glyf' || tag === 'loca' ? transform === 0 : transform !== 0;
    entries.push({
      tag,
      originalLength,
      transformLength: transformed ? base128(bytes, cursor) : undefined,
    });
  }

  const compressed = bytes.slice(cursor.at, cursor.at + compressedSize);
  const payload = new Uint8Array(brotliDecompressSync(Buffer.from(compressed)));
  const tables: Record<string, Uint8Array> = {};
  let offset = 0;
  for (const entry of entries) {
    const length = entry.transformLength ?? entry.originalLength;
    tables[entry.tag] = payload.slice(offset, offset + length);
    offset += length;
  }
  return tables;
}

/** Character-to-code-point map from a format-4 cmap subtable. */
function readCmap(cmap: Uint8Array): ReadonlyMap<number, number> {
  const numTables = u16(cmap, 2);
  let best: number | undefined;
  for (let index = 0; index < numTables; index++) {
    const platform = u16(cmap, 4 + index * 8);
    const encoding = u16(cmap, 6 + index * 8);
    const offset = u32(cmap, 8 + index * 8);
    if (u16(cmap, offset) === 4 && ((platform === 3 && encoding === 1) || platform === 0)) {
      best = offset;
    }
  }
  if (best === undefined) throw new Error('no format-4 cmap subtable');

  const segments = u16(cmap, best + 6) / 2;
  const ends = best + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const ranges = deltas + segments * 2;
  const map = new Map<number, number>();

  for (let segment = 0; segment < segments; segment++) {
    const end = u16(cmap, ends + segment * 2);
    const start = u16(cmap, starts + segment * 2);
    const delta = u16(cmap, deltas + segment * 2);
    const rangeAt = ranges + segment * 2;
    const range = u16(cmap, rangeAt);
    for (let code = start; code <= end && code !== 0xffff; code++) {
      let glyph: number;
      if (range === 0) {
        glyph = (code + delta) & 0xffff;
      } else {
        const address = rangeAt + range + (code - start) * 2;
        if (address + 1 >= cmap.length) continue;
        const value = u16(cmap, address);
        glyph = value === 0 ? 0 : (value + delta) & 0xffff;
      }
      if (glyph !== 0) map.set(code, glyph);
    }
  }
  return map;
}

function advancesOf(path: string): Readonly<Record<string, number>> {
  const tables = readWoff2(path);
  const head = tables.head;
  const hhea = tables.hhea;
  const hmtx = tables.hmtx;
  const cmap = tables.cmap;
  if (head === undefined || hhea === undefined || hmtx === undefined || cmap === undefined) {
    throw new Error(`${path} is missing head, hhea, hmtx, or cmap`);
  }

  const unitsPerEm = u16(head, 18);
  const metricCount = u16(hhea, 34);
  const map = readCmap(cmap);
  const advances: Record<string, number> = {};

  for (const char of CHARSET) {
    const glyph = map.get(char.codePointAt(0) ?? 0);
    if (glyph === undefined) continue;
    const raw = u16(hmtx, Math.min(glyph, metricCount - 1) * 4);
    advances[char] = Math.round((raw / unitsPerEm) * 1000);
  }
  return advances;
}

function main(): void {
  const directory = process.argv[2] ?? DEFAULT_FONT_DIR;
  const weights: Record<string, Readonly<Record<string, number>>> = {};
  for (const weight of ['400', '500', '600', '700']) {
    weights[weight] = advancesOf(`${directory}figtree-latin-${weight}-normal.woff2`);
  }

  const fixture = {
    font: 'Figtree',
    source: '@astryxdesign/theme-neutral 0.7.17 fonts/figtree-latin-{400,700}-normal.woff2',
    note: 'Advance widths in font units for unitsPerEm 1000, read from the shipped hmtx table by scripts/extract-figtree-advances.ts. Regenerate src/text-width.ts with scripts/generate-text-width.ts.',
    unitsPerEm: 1000,
    charset: CHARSET,
    weights: { '400': weights['400'], '700': weights['700'] },
  };

  writeFileSync(`${HERE}figtree-advances.json`, `${JSON.stringify(fixture, null, 2)}\n`);
  console.log(`wrote ${HERE}figtree-advances.json`);
}

main();
