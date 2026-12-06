#!/usr/bin/env python3
"""Measure image-space geometry of the reference diagrams.

Usage::

    ./scripts/uv.sh scripts/style/measure.py \
        --corpus /path/to/llm-arch-diagram --samples 12

The script reads ``images/<slug>.webp`` for a stratified sample: it sorts every
image by height and takes ``--samples`` slugs at even index steps, so the sample
spreads over canvas heights instead of the alphabet. Per image it reports the
image width and height, the title ink height in the top band, the pitch between
consecutive main-column box tops, and the height of the main-column boxes. It
prints one JSON object on stdout and writes nothing.

Lengths are in image pixels, with a ``canvas`` copy in reference-canvas pixels.
The corpus images are uniform scalings of the 2000px reference canvas, so the
canvas copy divides by ``width / 2000``; ``scripts/style-measure.mjs`` checks
that against the canvas height in the matching reproduction page.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter

import numpy as np
from PIL import Image

CANVAS_WIDTH = 2000.0
STROKE_LUMA = 70.0
INK_LUMA = 200.0
BRIGHT_LUMA = 240.0
LINE_WIDTH_MIN = 0.04
LINE_THICKNESS = 0.008
TITLE_BAND = 0.40
TITLE_MIN_WIDTH = 0.03
FILL_TOLERANCE = 10.0


def load(path: str) -> np.ndarray:
    return np.asarray(Image.open(path).convert('RGB')).astype(np.float64)


def luminance(rgb: np.ndarray) -> np.ndarray:
    return 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]


def runs(row: np.ndarray) -> list[tuple[int, int]]:
    """Half-open [start, end) runs of True in a boolean row."""

    padded = np.concatenate([[False], row, [False]])
    edges = np.flatnonzero(padded[1:] != padded[:-1])
    return [(int(a), int(b)) for a, b in zip(edges[0::2], edges[1::2])]


def title_ink_height(rgb: np.ndarray, luminance_image: np.ndarray) -> int | None:
    """Row extent of the tallest text line in the top band.

    A title row holds several glyph strokes and covers a wide share of the
    image, which tells it apart from a fill, a border, or an arrow shaft.
    """

    ink = luminance_image < INK_LUMA
    height, width = rgb.shape[:2]
    band = ink[: int(TITLE_BAND * height)]
    counts = []
    for row in range(band.shape[0]):
        strokes = [b - a for a, b in runs(band[row]) if b - a <= 0.05 * width]
        counts.append(sum(strokes) if len(strokes) >= 5 and sum(strokes) >= 0.03 * width else 0)
    counts = np.asarray(counts)
    rows = np.flatnonzero(counts > 0)
    if rows.size == 0:
        return None
    clusters: list[tuple[int, int]] = []
    start = previous = int(rows[0])
    for row in rows[1:]:
        if int(row) - previous > max(2, int(0.004 * height)):
            clusters.append((start, previous))
            start = int(row)
        previous = int(row)
    clusters.append((start, previous))
    heights = [last - first + 1 for first, last in clusters]
    return int(max(heights)) if heights else None


def horizontal_lines(rgb: np.ndarray, luminance_image: np.ndarray) -> list[tuple[int, int, int]]:
    """Thin horizontal strokes: (row, x0, x1), one row per border line."""

    stroke = luminance_image < STROKE_LUMA
    height, width = stroke.shape
    shortest = int(LINE_WIDTH_MIN * width)
    thickest = max(8, int(LINE_THICKNESS * height))
    found: list[tuple[int, int, int]] = []
    for y in range(height):
        for x0, x1 in runs(stroke[y]):
            if x1 - x0 < shortest:
                continue
            probe = x0 + (x1 - x0) // 2
            thickness = []
            for fraction in (0.25, 0.5, 0.75):
                column = x0 + int(fraction * (x1 - x0))
                up = y
                while up > 0 and stroke[up - 1, column]:
                    up -= 1
                down = y
                while down < height - 1 and stroke[down + 1, column]:
                    down += 1
                thickness.append(down - up + 1)
            if min(thickness) > thickest:
                continue
            found.append((y, x0, x1))
    return found


def main_column(lines: list[tuple[int, int, int]], width: int) -> tuple[int, int, int, list[int]] | None:
    """The stacked box column: where line midpoints concentrate, then its edges."""

    if not lines:
        return None
    bins = np.zeros(int(0.55 * width) // 8 + 2)
    for _, a, b in lines:
        centre = (a + b) // 2
        if centre // 8 < len(bins):
            bins[centre // 8] += 1
    centre = int(np.argmax(bins)) * 8 + 4
    near = [(row, a, b) for row, a, b in lines if abs((a + b) / 2 - centre) <= 0.08 * width]
    if len(near) < 6:
        return None
    x0 = int(np.median([a for _, a, _ in near]))
    x1 = int(np.median([b for _, _, b in near]))
    span = x1 - x0
    if span <= 0:
        return None
    kept = [row for row, a, b in near if a >= x0 - 0.15 * span and b <= x1 + 0.15 * span]
    if len(kept) < 4:
        return None
    return x0, x1, len(kept), kept


def group_rows(rows: list[int]) -> list[int]:
    groups: list[list[int]] = []
    for row in sorted(rows):
        if groups and row - groups[-1][-1] <= 3:
            groups[-1].append(row)
        else:
            groups.append([row])
    return [int(round(np.mean(group))) for group in groups]


def border_lines(lines: list[tuple[int, int, int]], rows: list[int]) -> list[tuple[int, int, int]]:
    """Merge the rows of each border into (row, x0, x1) with a median extent."""

    groups: list[list[int]] = []
    for row in sorted(rows):
        if groups and row - groups[-1][-1] <= 3:
            groups[-1].append(row)
        else:
            groups.append([row])
    out: list[tuple[int, int, int]] = []
    for group in groups:
        members = set(group)
        extents = [(a, b) for row, a, b in lines if row in members]
        out.append(
            (
                int(round(np.mean(group))),
                int(np.median([a for a, _ in extents])),
                int(np.median([b for _, b in extents])),
            )
        )
    return out


def column_boxes(
    rgb: np.ndarray, lines: list[tuple[int, int, int]], rows: list[int], x0: int, x1: int, scale: float
) -> tuple[list[int], list[int]] | None:
    """Boxes are consecutive border lines whose interior differs from the fill or holds text."""

    borders = border_lines(lines, rows)
    if len(borders) < 2:
        return None
    stroke = luminance(rgb) < STROKE_LUMA
    text = np.zeros_like(stroke)
    shortest = int(0.02 * rgb.shape[1])
    for row in range(stroke.shape[0]):
        for a, b in runs(stroke[row]):
            if b - a < shortest:
                text[row, a:b] = True
    width = rgb.shape[1]
    narrowest = 0.6 * (x1 - x0)
    heights: list[int] = []
    tops: list[int] = []
    for (top, a0, b0), (bottom, a1, b1) in zip(borders, borders[1:]):
        height = bottom - top
        if not 35 * scale <= height <= 260 * scale:
            continue
        left = min(a0, a1)
        right = max(b0, b1)
        if right - left < narrowest:
            continue
        fill_x = max(0, left - int(0.03 * width))
        probes = (left + int(0.3 * (right - left)), left + int(0.7 * (right - left)))
        inside = 0
        total = 0
        for row in range(top + 3, bottom - 2):
            fill = rgb[row, fill_x]
            total += 1
            if any(float(np.abs(rgb[row, probe] - fill).max()) > FILL_TOLERANCE for probe in probes):
                inside += 1
        labelled = int((text[top + 3:bottom - 2, left:right].sum(axis=1) >= 0.05 * width).sum())
        if total == 0:
            continue
        if inside / total < 0.5 and labelled < 2:
            continue
        heights.append(height)
        tops.append(top)
    if len(tops) < 4:
        return None
    pitches = []
    for index in range(len(tops) - 1):
        pitch = tops[index + 1] - tops[index]
        tallest = max(heights[index], heights[index + 1])
        if 0 < pitch - tallest <= tallest:
            pitches.append(pitch)
    return heights, pitches


def measure(path: str) -> dict:
    rgb = load(path)
    luminance_image = luminance(rgb)
    height, width = luminance_image.shape
    scale = width / CANVAS_WIDTH
    result: dict = {'width': int(width), 'height': int(height)}
    title = title_ink_height(rgb, luminance_image)
    if title is not None:
        result['titleGlyph'] = int(title)
        result['titleGlyphCanvas'] = int(round(title / scale))
    lines = horizontal_lines(rgb, luminance_image)
    column = main_column(lines, width)
    if column is not None:
        x0, x1, weight, rows = column
        result['column'] = {'x0': int(x0), 'x1': int(x1), 'lines': int(weight)}
        boxes = column_boxes(rgb, lines, rows, x0, x1, scale)
        if boxes is not None:
            heights, pitches = boxes
            result['boxHeights'] = [int(value) for value in heights]
            result['pitches'] = [int(value) for value in pitches]
            if heights:
                mode = Counter(heights).most_common(1)[0][0]
                result['boxHeight'] = int(mode)
                result['boxHeightCanvas'] = int(round(mode / scale))
            if pitches:
                mode = Counter(pitches).most_common(1)[0][0]
                result['pitch'] = int(mode)
                result['pitchCanvas'] = int(round(mode / scale))
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--corpus', required=True)
    parser.add_argument('--samples', type=int, default=12)
    parser.add_argument('--verbose', action='store_true')
    args = parser.parse_args()
    images = os.path.join(args.corpus, 'images')
    if not os.path.isdir(images):
        print(f'style:measure: no images directory at {images}', file=sys.stderr)
        return 2
    names = sorted(name for name in os.listdir(images) if name.endswith('.webp'))
    sizes = []
    for name in names:
        with Image.open(os.path.join(images, name)) as handle:
            sizes.append((handle.height, handle.width, name))
    sizes.sort()
    wanted = max(1, min(args.samples, len(sizes)))
    step = (len(sizes) - 1) / max(1, wanted - 1)
    sample = [sizes[int(round(index * step))] for index in range(wanted)]
    rows = []
    for height, width, name in sample:
        slug = name[:-5]
        try:
            result = measure(os.path.join(images, name))
        except Exception as error:  # noqa: BLE001 - report the image, keep the run going
            result = {'width': int(width), 'height': int(height), 'error': repr(error)}
        result['slug'] = slug
        rows.append(result)
        if args.verbose:
            print(json.dumps(result, sort_keys=True), file=sys.stderr)
    print(json.dumps({'schema': 'llm-arch-diagram.style-image/1', 'samples': rows}, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
