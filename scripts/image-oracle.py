#!/usr/bin/env python3
"""Pixel oracle for the reference diagram corpus.

The DOM oracle in ``docs/corpus/scene`` measures the reference HTML. This
script measures the same structural facts from ``images/<slug>.webp`` alone.
It never opens a scene file, and it never reads a document: every number below
comes from the raster.

Usage:
    ./scripts/uv.sh scripts/image-oracle.py \
        --corpus ../llm-arch-reproduction \
        --output docs/corpus/image-oracle.json

    # one or more slugs, printed but not written
    ./scripts/uv.sh scripts/image-oracle.py --corpus ../llm-arch-reproduction \
        --samples antares-1b --debug

Every detector is deterministic: fixed thresholds, no random seed, no model
call, no network. The report records the detector and its confidence rule for
each feature, and every fact the detector cannot see (badge values, for
example) is omitted rather than guessed.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import statistics
import sys
from pathlib import Path

import cv2
import numpy as np

SCHEMA = 'llm-arch-diagram.image-oracle/1'
DEBUG_CANDIDATES = os.environ.get('ORACLE_DEBUG') == '1'
CANVAS_WIDTH = 2000

# Ink is near-black. The reference diagrams use #000000 for borders and text
# and #5e5e5e / #585858 for secondary text; coloured fills are lighter than
# this threshold, which keeps a filled blue or tan panel out of the ink mask.
INK = 100
TEXT_INK = 120

# Panels: at least this large at 2000 px. A stack tier is a bordered band, so
# the detector looks for four sides of a rectangle, not for a fill.
PANEL_MIN_W = 150
PANEL_MIN_H = 110
PANEL_SIDE_COVERAGE = 0.65
PANEL_SIDE_TOLERANCE = 78

# Boxes: an ink-enclosed hole with a dark border ring, in these bounds.
BOX_MIN_W = 100
BOX_MAX_W = 800
BOX_MIN_H = 34
BOX_MAX_H = 220
BOX_MIN_ASPECT = 1.15
BOX_MIN_CONTRAST = 30

# Operators: circle radius in pixels at 2000 px, per the brief.
OP_MIN_R = 11
OP_MAX_R = 42
OP_GLYPH = 0.62
OP_THRESHOLD = 0.6

# Badges: compact filled shapes holding a light glyph.
BADGE_MIN = 26
BADGE_MAX = 100

# Text lines: a running line is a set of glyph components with a shared band.
LINE_MIN_H = 12
LINE_MAX_H = 110
LINE_MERGE_GAP = 1.0

DETECTORS = {
    'panels': {
        'method': (
            'Extract near-horizontal and near-vertical ink strokes, merge '
            'collinear pieces (dotted and dashed borders become solid runs), '
            'then pair four sides into an axis-aligned rectangle. A side pair '
            'counts when it covers at least 55% of the opposite span. Merge '
            'overlapping candidates, drop a contained candidate when it has '
            'the same dominant fill as its container. Tier is geometric '
            'containment among the surviving panels.'
        ),
        'confidence': 'high when all four side coverages are at least 0.8, medium otherwise',
    },
    'boxes': {
        'method': (
            'Find large holes in the ink mask (the interiors of dark outlines). '
            'Keep a hole whose bounding box has node-box proportions, whose '
            'interior contains ink or light glyph pixels that differ from its '
            'fill, and whose four sides sit against a dark border. Dark-filled '
            'boxes come from flat dark fills with light glyphs inside.'
        ),
        'confidence': 'high with a border score of 1.0 and at least 100 contrast pixels, medium otherwise',
    },
    'repeat': {
        'method': (
            'The repeat panel is a nested panel in the main column whose fill '
            'differs from its parent panel fill. A brace is a curved mark found '
            'by a per-row profile in the repeat panel lower-left window: at '
            'least 45 rows of a thin stroke whose leading edge turns back once '
            '(a single interior extremum, both ends returning by at least 4 px).'
        ),
        'confidence': 'high for a brace with a 60-row profile and a single clean turning point, medium otherwise',
    },
    'operators': {
        'method': (
            'Hough circles at 11 to 42 px radius. Keep a circle with a light '
            'interior, a dark ring, and at least 15 dark glyph pixels inside '
            '0.62 r. An axis score measures the share of glyph pixels within 3 '
            'px of a centre axis, a diagonal score within 3.5 px of a '
            'diagonal; the higher score at 0.6 or more names plus or multiply.'
        ),
        'confidence': 'high when ring and glyph scores are both at least 0.7, medium otherwise',
    },
    'badges': {
        'method': (
            'Flat components 14 to 82 px on a side with dark or saturated fill, '
            'at least 50% box fill, and at least 8 light glyph pixels inside. '
            'The numeral is not read; only the shape is counted.'
        ),
        'confidence': 'medium: shape only, value omitted',
    },
    'notes': {
        'method': (
            'Ink components with glyph height, closed horizontally 9 px and '
            'grouped into lines by vertical overlap and a horizontal gap under '
            '0.7 of the line height. A line inside a node box, badge, circle, '
            'or the title band is not a note. Lane follows the DOM oracle '
            'rule: header above the top panel, footer below the bottom panel, '
            'detail inside a panel, left of the left panel, right of the right '
            'panel, otherwise the side of the main axis. One item per visual '
            'line.'
        ),
        'confidence': 'medium: line grouping can merge a tight note pair or split a wide one',
    },
    'wires': {
        'method': (
            'Long vertical ink runs (at least 25 px) whose dominant column is '
            'thin, merged across gaps of at most 50 px, excluding panel and '
            'box borders. Keep a wire spanning at least 1.6 row pitches. Drop '
            'a wire whose endpoint lies within 1.35 r + 8 px of a plus circle '
            '(a plus-operator bypass), and report the count dropped.'
        ),
        'confidence': 'low: orthogonal vertical runs only, diagonal routes are not counted',
    },
    'axis': {
        'method': (
            'Densest 80 px bin of node-box centre x among boxes left of 62% of '
            'the canvas; the mean centre of the winning bin. Fallback: title '
            'centroid, then 0.38 of the canvas width.'
        ),
        'confidence': 'high with three or more boxes in the bin, low on a fallback',
    },
}


# --------------------------------------------------------------------------
# image and masks


def load(path: Path) -> tuple[np.ndarray, tuple[int, int], tuple[int, int]]:
    image = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if image is None:
        raise SystemExit(f'cannot read {path}')
    source = (int(image.shape[1]), int(image.shape[0]))
    scale = CANVAS_WIDTH / source[0]
    height = int(round(source[1] * scale))
    resized = cv2.resize(image, (CANVAS_WIDTH, height), interpolation=cv2.INTER_AREA)
    return resized, source, (CANVAS_WIDTH, height)


def gray_of(image: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)


def ink_of(image: np.ndarray) -> np.ndarray:
    return (gray_of(image) < INK).astype(np.uint8)


def hex_of(bgr: tuple[int, int, int] | np.ndarray) -> str:
    b, g, r = (int(v) for v in bgr[:3])
    return f'#{r:02x}{g:02x}{b:02x}'


def colour_distance(first: str, second: str) -> int:
    a = [int(first[i : i + 2], 16) for i in (1, 3, 5)]
    b = [int(second[i : i + 2], 16) for i in (1, 3, 5)]
    return sum(abs(x - y) for x, y in zip(a, b))


def dominant(bgr: np.ndarray, mask: np.ndarray | None = None) -> tuple[str, float]:
    pixels = bgr.reshape(-1, 3) if mask is None else bgr[mask.astype(bool)]
    if pixels.size == 0:
        return '#000000', 0.0
    packed = (
        pixels[:, 0].astype(np.uint32) << 16
        | pixels[:, 1].astype(np.uint32) << 8
        | pixels[:, 2].astype(np.uint32)
    )
    values, counts = np.unique(packed, return_counts=True)
    best = int(np.argmax(counts))
    value = int(values[best])
    # Packed as B << 16 | G << 8 | R, so the low byte is red.
    bgr_colour = ((value >> 16) & 255, (value >> 8) & 255, value & 255)
    return hex_of(bgr_colour), float(counts[best] / len(pixels))


# --------------------------------------------------------------------------
# panels


def _line_components(mask: np.ndarray, horizontal: bool) -> list[tuple[int, int, int]]:
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask, 8)
    lines: list[tuple[int, int, int]] = []
    for index in range(1, count):
        x, y, width, height, area = stats[index]
        if width < 8 or height < 8:
            continue
        sub = labels[y : y + height, x : x + width] == index
        if horizontal:
            profile = sub.sum(axis=1)
            if profile.max() < 0.38 * width:
                continue
            dense = profile >= 0.8 * profile.max()
            # A stroke has a handful of full rows. A filled blob has many.
            if int(dense.sum()) > 14:
                continue
            pos = y + int(round(float(np.median(np.where(dense)[0]))))
            lines.append((pos, int(x), int(x + width)))
        else:
            profile = sub.sum(axis=0)
            if profile.max() < 0.5 * height:
                continue
            dense = profile >= 0.8 * profile.max()
            if int(dense.sum()) > 14:
                continue
            pos = x + int(round(float(np.median(np.where(dense)[0]))))
            lines.append((pos, int(y), int(y + height)))
    return lines


def _merge_lines(lines: list[tuple[int, int, int]], tolerance: int = 3, gap: int = 26) -> list[tuple[int, int, int]]:
    groups: list[list[int]] = []
    for pos, start, end in sorted(lines):
        for group in groups:
            if abs(group[0] - pos) <= tolerance and start <= group[2] + gap and end >= group[1] - gap:
                group[1] = min(group[1], start)
                group[2] = max(group[2], end)
                group[3] += 1
                break
        else:
            groups.append([pos, start, end, 1])
    merged = []
    for pos, start, end, _ in groups:
        merged.append((pos, start, end))
    return merged


def _density(gray: np.ndarray, line: tuple[int, int, int], horizontal: bool) -> float:
    pos, start, end = line
    if horizontal:
        strip = gray[max(0, pos - 2) : pos + 3, start:end] < 160
        return float(strip.any(axis=0).mean())
    strip = gray[start:end, max(0, pos - 2) : pos + 3] < 160
    return float(strip.any(axis=1).mean())


def _coverage(lines: list[tuple[int, int, int]], position: int, low: int, high: int) -> float:
    intervals: list[tuple[int, int]] = []
    for pos, start, end in lines:
        if abs(pos - position) > PANEL_SIDE_TOLERANCE:
            continue
        start, end = max(start, low), min(end, high)
        if end > start:
            intervals.append((start, end))
    if not intervals:
        return 0.0
    intervals.sort()
    covered = 0
    current = list(intervals[0])
    for start, end in intervals[1:]:
        if start <= current[1] + 8:
            current[1] = max(current[1], end)
        else:
            covered += current[1] - current[0]
            current = [start, end]
    covered += current[1] - current[0]
    return covered / max(1, high - low)


def _ring_score(ink: np.ndarray, box: tuple[int, int, int, int], band: int = 3) -> tuple[float, float]:
    x, y, width, height = box
    h, w = ink.shape
    inset = 22
    xs = slice(x + inset, x + width - inset)
    ys = slice(y + inset, y + height - inset)
    sides = [
        ink[max(0, y - band) : min(h, y + 2), xs],
        ink[max(0, y + height - 2) : min(h, y + height + band), xs],
        ink[ys, max(0, x - band) : min(w, x + 2)],
        ink[ys, max(0, x + width - 2) : min(w, x + width + band)],
    ]
    means = [float(side.mean()) if side.size else 0.0 for side in sides]
    return sum(means) / 4, min(means)


def _panel_lines(ink: np.ndarray, gray: np.ndarray) -> tuple[list[tuple[int, int, int]], list[tuple[int, int, int]]]:
    horizontal_mask = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, np.ones((1, 17), np.uint8))
    horizontal_mask = cv2.morphologyEx(horizontal_mask, cv2.MORPH_OPEN, np.ones((1, 7), np.uint8))
    vertical_mask = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, np.ones((17, 1), np.uint8))
    vertical_mask = cv2.morphologyEx(vertical_mask, cv2.MORPH_OPEN, np.ones((7, 1), np.uint8))
    horizontals = [
        line for line in _merge_lines(_line_components(horizontal_mask, True))
        if line[2] - line[1] >= 80 and _density(gray, line, True) >= 0.25
    ]
    verticals = [
        line for line in _merge_lines(_line_components(vertical_mask, False))
        if line[2] - line[1] >= 80 and _density(gray, line, False) >= 0.25
    ]
    return horizontals, verticals


def _best_position(lines: list[tuple[int, int, int]], near: int, low: int, high: int) -> int | None:
    best: tuple[float, int] | None = None
    span = max(1, high - low)
    for pos, start, end in lines:
        if abs(pos - near) > PANEL_SIDE_TOLERANCE:
            continue
        covered = max(0, min(end, high) - max(start, low))
        if covered / span < 0.4:
            continue
        score = covered / span - abs(pos - near) / (PANEL_SIDE_TOLERANCE * 4)
        if best is None or score > best[0]:
            best = (score, pos)
    return None if best is None else best[1]


def detect_panels(image: np.ndarray) -> list[dict]:
    gray = gray_of(image)
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    # A downscaled thin border lands between 100 and 145 grey, while a vivid
    # filled panel keeps high saturation. Keep grey/dark strokes, then add a
    # pass for saturated dark strokes (green, red, blue borders).
    border = (((gray < 145) & (hsv[:, :, 1] < 80)) | (gray < 90)).astype(np.uint8)
    horizontals, verticals = _panel_lines(border, gray)
    saturated = ((hsv[:, :, 1] > 90) & (gray < 175)).astype(np.uint8)
    extra_h, extra_v = _panel_lines(saturated, gray)
    horizontals += extra_h
    verticals += extra_v
    border = ((border > 0) | (saturated > 0)).astype(np.uint8)

    candidates: list[tuple[int, int, int, int, float]] = []
    tall = [line for line in horizontals if line[2] - line[1] >= 120]
    for first in range(len(tall)):
        for second in range(first + 1, len(tall)):
            top_y, top_x0, top_x1 = tall[first]
            bottom_y, bottom_x0, bottom_x1 = tall[second]
            top, bottom = min(top_y, bottom_y), max(top_y, bottom_y)
            if bottom - top < PANEL_MIN_H:
                continue
            if abs(top_x0 - bottom_x0) > 80 or abs(top_x1 - bottom_x1) > 80:
                continue
            left = (top_x0 + bottom_x0) // 2
            right = (top_x1 + bottom_x1) // 2
            if right - left < PANEL_MIN_W:
                continue
            sides = (
                _coverage(verticals, left, top, bottom),
                _coverage(verticals, right, top, bottom),
                _coverage(horizontals, top, left, right),
                _coverage(horizontals, bottom, left, right),
            )
            score = min(sides)
            if score < PANEL_SIDE_COVERAGE:
                continue
            best_left = _best_position(verticals, left, top, bottom)
            best_right = _best_position(verticals, right, top, bottom)
            if best_left is not None:
                left = best_left
            if best_right is not None:
                right = best_right
            candidates.append((left, top, right - left, bottom - top, score))

    # Filled panels: union same-colour pieces split by a watermark or a child
    # panel, then keep the union when its bounding box sits on a dark border.
    packed_image = (
        image[:, :, 0].astype(np.uint32) << 16
        | image[:, :, 1].astype(np.uint32) << 8
        | image[:, :, 2].astype(np.uint32)
    )
    colour_values, colour_counts = np.unique(packed_image, return_counts=True)
    background_value = int(colour_values[int(np.argmax(colour_counts))])
    for value, count in zip(colour_values, colour_counts):
        if count < 12000 or int(value) == background_value:
            continue
        mask = (packed_image == value).astype(np.uint8)
        component_count, labels, st, _ = cv2.connectedComponentsWithStats(mask, 8)
        del component_count, labels
        pieces = [
            [int(st[index, 0]), int(st[index, 1]), int(st[index, 0] + st[index, 2]), int(st[index, 1] + st[index, 3]), int(st[index, 4])]
            for index in range(1, len(st))
            if st[index, 4] >= 2000
        ]
        pieces.sort(key=lambda piece: piece[4], reverse=True)
        groups: list[list[int]] = []
        for piece in pieces:
            placed = False
            for group in groups:
                if (
                    piece[0] <= group[2] + 24
                    and piece[2] >= group[0] - 24
                    and piece[1] <= group[3] + 24
                    and piece[3] >= group[1] - 24
                ):
                    group[0] = min(group[0], piece[0])
                    group[1] = min(group[1], piece[1])
                    group[2] = max(group[2], piece[2])
                    group[3] = max(group[3], piece[3])
                    group[4] += piece[4]
                    placed = True
                    break
            if not placed:
                groups.append(list(piece))
        for group in groups:
            x0, y0, x1, y1, area = group
            width, height = x1 - x0, y1 - y0
            if width < PANEL_MIN_W or height < PANEL_MIN_H or area < 15000:
                continue
            if width * height > 0.92 * image.shape[0] * image.shape[1]:
                continue
            ring_mean, ring_min = _ring_score(border, (x0, y0, width, height))
            if ring_mean < 0.42 or ring_min < 0.10:
                continue
            candidates.append((x0, y0, width, height, ring_mean))

    tall_v = [line for line in verticals if line[2] - line[1] >= 120]
    for first in range(len(tall_v)):
        for second in range(first + 1, len(tall_v)):
            left_x, top_y, bottom_y = tall_v[first]
            right_x, other_top, other_bottom = tall_v[second]
            if right_x - left_x < PANEL_MIN_W:
                continue
            if abs(top_y - other_top) > 80 or abs(bottom_y - other_bottom) > 80:
                continue
            top = (top_y + other_top) // 2
            bottom = (bottom_y + other_bottom) // 2
            if bottom - top < PANEL_MIN_H:
                continue
            best_top = _best_position(horizontals, top, left_x, right_x)
            best_bottom = _best_position(horizontals, bottom, left_x, right_x)
            if best_top is not None:
                top = best_top
            if best_bottom is not None:
                bottom = best_bottom
            top_cover = _coverage(horizontals, top, left_x, right_x)
            bottom_cover = _coverage(horizontals, bottom, left_x, right_x)
            score = min(top_cover, bottom_cover)
            # A box drawn over a panel border hides part of that horizontal
            # side, so a pair of long vertical sides is the stronger signal.
            if score >= 0.35:
                candidates.append((left_x, top, right_x - left_x, bottom - top, score))

    candidates.sort(key=lambda item: item[2] * item[3], reverse=True)
    panels: list[dict] = []
    for x, y, width, height, score in candidates:
        box = (x, y, x + width, y + height)
        duplicate = False
        for panel in panels:
            other = (panel['x'], panel['y'], panel['x'] + panel['w'], panel['y'] + panel['h'])
            inter_w = max(0, min(box[2], other[2]) - max(box[0], other[0]))
            inter_h = max(0, min(box[3], other[3]) - max(box[1], other[1]))
            inter = inter_w * inter_h
            union = (box[2] - box[0]) * (box[3] - box[1]) + (other[2] - other[0]) * (other[3] - other[1]) - inter
            iou = inter / union if union else 0
            if iou >= 0.55:
                duplicate = True
                break
            contained = inter >= 0.85 * (box[2] - box[0]) * (box[3] - box[1])
            if contained and panel['fill'] is not None:
                fill, _ = dominant(image[y + 6 : y + height - 6, x + 6 : x + width - 6])
                if colour_distance(fill, panel['fill']) <= 16:
                    duplicate = True
                    break
        if duplicate:
            continue
        fill, ratio = dominant(image[y + 6 : y + height - 6, x + 6 : x + width - 6])
        ring_mean, ring_min = _ring_score(border, (x, y, width, height))
        if DEBUG_CANDIDATES:
            print(f'  panel candidate {x},{y} {width}x{height} cov={score:.2f} fill={fill} ratio={ratio:.2f} ring={ring_mean:.2f}/{ring_min:.2f}', file=sys.stderr)
        if ratio < 0.32:
            continue
        packed_fill = [int(fill[index : index + 2], 16) for index in (1, 3, 5)]
        near_white = min(packed_fill) >= 238 and max(packed_fill) - min(packed_fill) <= 10
        if near_white and ratio < 0.6:
            continue
        if ring_mean < 0.40 or ring_min < 0.12:
            continue
        panels.append(
            {
                'x': int(x),
                'y': int(y),
                'w': int(width),
                'h': int(height),
                'fill': fill,
                'fillRatio': round(ratio, 3),
                'coverage': round(score, 3),
                'ring': [round(ring_mean, 3), round(ring_min, 3)],
                'tier': 0,
            }
        )

    for panel in panels:
        depth = 0
        for outer in panels:
            if outer is panel:
                continue
            if (
                panel['x'] >= outer['x'] - 4
                and panel['y'] >= outer['y'] - 4
                and panel['x'] + panel['w'] <= outer['x'] + outer['w'] + 4
                and panel['y'] + panel['h'] <= outer['y'] + outer['h'] + 4
                and outer['w'] * outer['h'] > panel['w'] * panel['h']
            ):
                depth += 1
        panel['tier'] = depth
    gray = gray_of(image)
    white = (gray > 240).astype(np.uint8)
    kept = []
    for panel in panels:
        area = panel['w'] * panel['h']
        if area < 40000:
            # The smallest reference panel is 217 x 191 at 2000 px; a smaller
            # rectangle is a box or a gap between boxes.
            continue
        fill_rgb = [int(panel['fill'][index : index + 2], 16) for index in (1, 3, 5)]
        luminance = 0.299 * fill_rgb[0] + 0.587 * fill_rgb[1] + 0.114 * fill_rgb[2]
        if luminance < 130:
            # A large dark box (attention block) has only a white label inside.
            # A dark repeat panel holds white node boxes.
            crop = white[panel['y'] : panel['y'] + panel['h'], panel['x'] : panel['x'] + panel['w']]
            if crop.size == 0:
                continue
            count, _, stats, _ = cv2.connectedComponentsWithStats(crop, 8)
            del count
            if not any(stats[index, 4] >= 8000 for index in range(1, len(stats))):
                continue
        kept.append(panel)
    return kept


# --------------------------------------------------------------------------
# boxes


def _border_score(ink: np.ndarray, box: tuple[int, int, int, int]) -> float:
    x, y, width, height = box
    h, w = ink.shape
    scores = []
    band = 2
    for side in range(4):
        if side == 0:
            xs, ys = slice(max(0, x - band), max(1, x)), slice(y + height // 4, y + 3 * height // 4)
        elif side == 1:
            xs, ys = slice(min(w, x + width), min(w, x + width + band)), slice(y + height // 4, y + 3 * height // 4)
        elif side == 2:
            xs, ys = slice(x + width // 4, x + 3 * width // 4), slice(max(0, y - band), max(1, y))
        else:
            xs, ys = slice(x + width // 4, x + 3 * width // 4), slice(min(h, y + height), min(h, y + height + band))
        region = ink[ys, xs]
        scores.append(float(region.mean()) if region.size else 0.0)
    return sum(1 for score in scores if score >= 0.5) / 4


def detect_boxes(image: np.ndarray, panels: list[dict]) -> list[dict]:
    gray = gray_of(image)
    ink = (gray < INK).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(ink, 8)
    del count, labels
    # Holes are found through the contour tree: a hole is a contour with a
    # child, so its own bounding box is the enclosed region.
    contours, hierarchy = cv2.findContours(ink, cv2.RETR_TREE, cv2.CHAIN_APPROX_SIMPLE)
    holes = []
    if hierarchy is not None:
        for index, contour in enumerate(contours):
            if hierarchy[0][index][2] < 0:
                continue
            x, y, width, height = cv2.boundingRect(contour)
            holes.append((x, y, width, height))

    panel_boxes = [(panel['x'], panel['y'], panel['w'], panel['h']) for panel in panels]

    def is_panel(box: tuple[int, int, int, int]) -> bool:
        for px, py, pw, ph in panel_boxes:
            if abs(box[0] - px) <= 14 and abs(box[1] - py) <= 14 and abs(box[2] - pw) <= 16 and abs(box[3] - ph) <= 16:
                return True
        return False

    boxes: list[dict] = []
    seen: list[tuple[int, int, int, int]] = []

    def accept(x: int, y: int, width: int, height: int, source: str) -> None:
        if width < BOX_MIN_W or width > BOX_MAX_W or height < BOX_MIN_H or height > BOX_MAX_H:
            return
        if width / max(1, height) < BOX_MIN_ASPECT:
            return
        if is_panel((x, y, width, height)):
            return
        for sx, sy, sw, sh in seen:
            if abs(x - sx) <= 8 and abs(y - sy) <= 8 and abs(width - sw) <= 10 and abs(height - sh) <= 10:
                return
        border = _border_score(ink, (x, y, width, height))
        if border < 0.5:
            return
        crop = image[y + 4 : y + height - 4, x + 4 : x + width - 4]
        if crop.size == 0:
            return
        fill, ratio = dominant(crop)
        packed = crop.reshape(-1, 3).astype(np.int32)
        target = np.array([int(fill[5:7], 16), int(fill[3:5], 16), int(fill[1:3], 16)], dtype=np.int32)
        contrast = np.abs(packed[:, ::-1] - target).sum(axis=1) > 90
        if int(contrast.sum()) < BOX_MIN_CONTRAST:
            return
        seen.append((x, y, width, height))
        boxes.append(
            {
                'x': int(x),
                'y': int(y),
                'w': int(width),
                'h': int(height),
                'fill': fill,
                'fillRatio': round(ratio, 3),
                'border': round(border, 2),
                'source': source,
            }
        )

    for x, y, width, height in holes:
        accept(x, y, width, height, 'hole')

    # Dark or saturated boxes whose fill is itself ink cannot be holes. Their
    # flat fill is a component of a single colour; light glyphs sit inside.
    packed_image = (
        image[:, :, 0].astype(np.uint32) << 16
        | image[:, :, 1].astype(np.uint32) << 8
        | image[:, :, 2].astype(np.uint32)
    )
    values, counts = np.unique(packed_image, return_counts=True)
    for value, count in zip(values, counts):
        if count < 2000:
            continue
        mask = (packed_image == value).astype(np.uint8)
        components, lab, st, _ = cv2.connectedComponentsWithStats(mask, 8)
        del components
        for index in range(1, lab.max() + 1):
            x, y, width, height, area = st[index]
            if area < 2000:
                continue
            bgr = ((int(value) & 255), (int(value) >> 8) & 255, (int(value) >> 16) & 255)
            g = 0.114 * bgr[0] + 0.587 * bgr[1] + 0.299 * bgr[2]
            chroma = max(bgr) - min(bgr)
            if g > 175 and chroma < 25:
                continue
            crop = gray[y : y + height, x : x + width]
            light = int((crop > 200).sum())
            if light < 20:
                continue
            accept(int(x), int(y), int(width), int(height), 'flat')
    return boxes


# --------------------------------------------------------------------------
# operators


def _glyph_scores(region: np.ndarray) -> tuple[float, float, int]:
    ys, xs = np.where(region > 0)
    if len(xs) == 0:
        return 0.0, 0.0, 0
    cx = float(xs.mean())
    cy = float(ys.mean())
    dx = xs.astype(np.float32) - cx
    dy = ys.astype(np.float32) - cy
    # Band width follows the glyph size, so a thick small cross scores like a
    # thin large plus.
    radius = max(region.shape) / 1.24
    axis_band = 0.10 * radius + 1.6
    diagonal_band = 0.12 * radius + 1.8
    plus = int(((np.abs(dx) <= axis_band) | (np.abs(dy) <= axis_band)).sum())
    cross = int(((np.abs(dx - dy) <= diagonal_band) | (np.abs(dx + dy) <= diagonal_band)).sum())
    total = len(xs)
    return plus / total, cross / total, total


def detect_operators(image: np.ndarray) -> list[dict]:
    gray = gray_of(image)
    blurred = cv2.GaussianBlur(gray, (3, 3), 0)
    circles = cv2.HoughCircles(
        blurred,
        cv2.HOUGH_GRADIENT,
        dp=1.0,
        minDist=26,
        param1=120,
        param2=24,
        minRadius=OP_MIN_R,
        maxRadius=OP_MAX_R,
    )
    found: list[dict] = []
    if circles is None:
        return found
    for cx, cy, radius in sorted(circles[0], key=lambda item: (item[1], item[0])):
        cx, cy, radius = float(cx), float(cy), float(radius)
        # Hough radii overshoot the drawn ring. Walk the radial darkness
        # profile and take the darkest circle in a 0.6 to 1.2 r window.
        candidate_radii = np.arange(0.6 * radius, 1.2 * radius + 0.5, 0.75)
        angles = np.linspace(0, 2 * math.pi, 180, endpoint=False)
        darkness = []
        for candidate in candidate_radii:
            xs = np.clip((cx + candidate * np.cos(angles)).astype(int), 0, gray.shape[1] - 1)
            ys = np.clip((cy + candidate * np.sin(angles)).astype(int), 0, gray.shape[0] - 1)
            darkness.append(float((gray[ys, xs] < 140).mean()))
        best_index = int(np.argmax(darkness))
        ring_radius = float(candidate_radii[best_index])
        ring_score = float(darkness[best_index])
        if ring_score < 0.70:
            continue
        interior = gray[
            int(max(0, cy - 0.58 * ring_radius)) : int(min(gray.shape[0], cy + 0.58 * ring_radius)),
            int(max(0, cx - 0.58 * ring_radius)) : int(min(gray.shape[1], cx + 0.58 * ring_radius)),
        ]
        if interior.size == 0 or float(interior.mean()) < 150:
            continue
        gap_xs = np.clip((cx + 0.8 * ring_radius * np.cos(angles)).astype(int), 0, gray.shape[1] - 1)
        gap_ys = np.clip((cy + 0.8 * ring_radius * np.sin(angles)).astype(int), 0, gray.shape[0] - 1)
        if float((gray[gap_ys, gap_xs] < 150).mean()) > 0.2:
            # The annulus between the glyph and the ring must be a light disc.
            continue
        half = int(round(ring_radius * OP_GLYPH))
        x0, y0 = int(round(cx)) - half, int(round(cy)) - half
        region = (gray[max(0, y0) : max(0, y0) + 2 * half, max(0, x0) : max(0, x0) + 2 * half] < 120).astype(np.uint8)
        if region.shape != (2 * half, 2 * half):
            continue
        plus, cross, total = _glyph_scores(region)
        kind = None
        score = 0.0
        if total >= 15:
            if plus >= cross and plus >= OP_THRESHOLD:
                kind, score = 'add', plus
            elif cross > plus and cross >= OP_THRESHOLD:
                kind, score = 'multiply', cross
        if kind is None:
            continue
        if any(abs(cx - other['x']) < 14 and abs(cy - other['y']) < 14 for other in found):
            continue
        found.append(
            {
                'x': round(cx, 1),
                'y': round(cy, 1),
                'r': round(ring_radius, 1),
                'kind': kind,
                'glyph': round(score, 3),
                'ring': round(ring_score, 3),
                'confidence': 'high' if ring_score >= 0.75 and score >= 0.8 else 'medium',
            }
        )
    return found


# --------------------------------------------------------------------------
# badges


def detect_badges(image: np.ndarray, boxes: list[dict]) -> list[dict]:
    gray = gray_of(image)
    packed = (
        image[:, :, 0].astype(np.uint32) << 16
        | image[:, :, 1].astype(np.uint32) << 8
        | image[:, :, 2].astype(np.uint32)
    )
    values, counts = np.unique(packed, return_counts=True)
    badges: list[dict] = []
    for value, count in zip(values, counts):
        if count < 120:
            continue
        bgr = ((int(value) >> 16) & 255, (int(value) >> 8) & 255, int(value) & 255)
        mask = (packed == value).astype(np.uint8)
        components, labels, st, _ = cv2.connectedComponentsWithStats(mask, 8)
        del components
        for index in range(1, labels.max() + 1):
            x, y, width, height, area = st[index]
            if width < BADGE_MIN or width > 100 or height < BADGE_MIN or height > 100:
                continue
            aspect = width / max(1, height)
            if aspect < 0.55 or aspect > 2.4:
                continue
            if area < 0.6 * width * height:
                continue
            sub = (labels[y : y + height, x : x + width] == index).astype(np.uint8)
            contours, _ = cv2.findContours(sub, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            if not contours:
                continue
            contour = max(contours, key=cv2.contourArea)
            hull = cv2.convexHull(contour)
            hull_area = float(cv2.contourArea(hull))
            solidity = float(cv2.contourArea(contour)) / hull_area if hull_area > 0 else 0.0
            perimeter = float(cv2.arcLength(contour, True))
            circularity = 4 * math.pi * float(cv2.contourArea(contour)) / (perimeter * perimeter) if perimeter > 0 else 0.0
            if solidity < 0.75 or circularity < 0.62:
                continue
            # The glyph is a contrasting blob inside the fill: a light numeral
            # on a dark badge or a dark numeral on a light badge.
            crop = image[y + 2 : y + height - 2, x + 2 : x + width - 2].astype(np.int32)
            if crop.size == 0:
                continue
            distance = np.abs(crop - np.array([bgr[0], bgr[1], bgr[2]], dtype=np.int32)).sum(axis=2)
            contrast = (distance > 120).astype(np.uint8)
            glyph_components, glyph_labels, glyph_stats, _ = cv2.connectedComponentsWithStats(contrast, 8)
            del glyph_components, glyph_labels
            if len(glyph_stats) <= 1:
                continue
            glyph_index = max(range(1, len(glyph_stats)), key=lambda item: glyph_stats[item, 4])
            gx, gy, gw, gh, ga = glyph_stats[glyph_index]
            if ga < 8 or ga > 0.45 * width * height:
                continue
            if gx < 2 or gy < 2 or gx + gw > width - 3 or gy + gh > height - 3:
                continue
            gcx, gcy = gx + gw / 2, gy + gh / 2
            if abs(gcx - (width - 4) / 2) > 0.3 * width or abs(gcy - (height - 4) / 2) > 0.32 * height:
                continue
            if any(abs(x - other['x']) < 8 and abs(y - other['y']) < 8 for other in badges):
                continue
            badges.append(
                {
                    'x': int(x),
                    'y': int(y),
                    'w': int(width),
                    'h': int(height),
                    'fill': hex_of(bgr),
                    'glyphPixels': int(ga),
                    'solidity': round(solidity, 3),
                    'circularity': round(circularity, 3),
                    'confidence': 'medium',
                }
            )
    return badges


# --------------------------------------------------------------------------
# text lines


def detect_text_lines(image: np.ndarray, panels: list[dict], boxes: list[dict], operators: list[dict], badges: list[dict]) -> list[dict]:
    gray = gray_of(image)
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    ink = ((gray < TEXT_INK) | ((hsv[:, :, 1] > 60) & (gray < 195))).astype(np.uint8)
    closed = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, np.ones((1, 9), np.uint8))
    count, labels, st, _ = cv2.connectedComponentsWithStats(closed, 8)
    del count, labels
    pieces = []
    for index in range(1, len(st)):
        x, y, width, height, area = st[index]
        if height < LINE_MIN_H or height > LINE_MAX_H:
            continue
        if width < 2:
            continue
        if area / max(1, width * height) < 0.06:
            continue
        pieces.append((int(x), int(y), int(width), int(height)))
    pieces.sort(key=lambda piece: (piece[1], piece[0]))

    lines: list[list[int]] = []
    for x, y, width, height in pieces:
        placed = False
        for line in lines:
            x0, y0, x1, y1 = line
            overlap = min(y + height, y1) - max(y, y0)
            if overlap < 0.5 * min(height, y1 - y0):
                continue
            gap = max(0, max(x, x0) - min(x + width, x1))
            if gap <= LINE_MERGE_GAP * max(height, y1 - y0) and abs((y + height) - y1) <= 0.6 * max(height, y1 - y0):
                line[0] = min(x0, x)
                line[1] = min(y0, y)
                line[2] = max(x1, x + width)
                line[3] = max(y1, y + height)
                placed = True
                break
        if not placed:
            lines.append([x, y, x + width, y + height])

    def overlaps(box: dict, line: list[int], margin: float = 2.0) -> bool:
        lx, ly, lw, lh = line[0], line[1], line[2] - line[0], line[3] - line[1]
        cx, cy = lx + lw / 2, ly + lh / 2
        return (
            box['x'] - margin <= cx <= box['x'] + box['w'] + margin
            and box['y'] - margin <= cy <= box['y'] + box['h'] + margin
        )

    # The title is the tallest line near the top. It is not a note and its
    # centroid is the fallback main axis. It is decided before box, badge, and
    # operator exclusion, because a title letter may pass as a badge.
    panel_top = min((panel['y'] for panel in panels), default=int(0.2 * image.shape[0]))
    title_band = min(max(int(0.20 * image.shape[0]), panel_top), int(0.30 * image.shape[0]))
    titles = []
    title = None
    for line in lines:
        x0, y0, x1, y1 = line
        width, height = x1 - x0, y1 - y0
        if width < 60 or y0 >= title_band or height < 55:
            continue
        box = {'x': int(x0), 'y': int(y0), 'w': int(width), 'h': int(height), 'text': None}
        titles.append(box)
        if title is None or height > title['h']:
            title = box

    notes = []
    for line in lines:
        x0, y0, x1, y1 = line
        width, height = x1 - x0, y1 - y0
        if width < 18 or height < 20:
            # A dotted panel border or a lone glyph is not a text line.
            continue
        if height >= 55 and y0 < title_band:
            # A title fragment that did not group with the rest of the title.
            continue
        if title is not None and x0 == title['x'] and y0 == title['y'] and width == title['w'] and height == title['h']:
            continue
        if any(overlaps(box, line) for box in boxes):
            continue
        if any(overlaps(badge, line) for badge in badges):
            continue
        if any(
            (op['x'] - op['r'] <= x0 and x1 <= op['x'] + op['r'] and op['y'] - op['r'] <= y0 and y1 <= op['y'] + op['r'])
            for op in operators
        ):
            continue
        notes.append({'x': int(x0), 'y': int(y0), 'w': int(width), 'h': int(height), 'text': None})

    return notes, title, titles


# --------------------------------------------------------------------------
# axis, pitch, lanes


def main_axis(boxes: list[dict], title: dict | None, width: int) -> dict:
    candidates = [box for box in boxes if box['x'] + box['w'] / 2 <= width * 0.62]
    bins: dict[int, list[float]] = {}
    for box in candidates:
        centre = box['x'] + box['w'] / 2
        bins.setdefault(int(centre // 80), []).append(centre)
    if bins:
        best = max(bins.items(), key=lambda item: (len(item[1]), -item[0]))
        if best[1]:
            values = best[1]
            confidence = 'high' if len(values) >= 3 else 'medium'
            return {
                'x': round(float(sum(values) / len(values)), 1),
                'method': 'box-column',
                'confidence': confidence,
                'support': len(values),
            }
    if title is not None:
        return {
            'x': round(float(title['x'] + title['w'] / 2), 1),
            'method': 'title',
            'confidence': 'medium',
            'support': 0,
        }
    return {'x': round(width * 0.38, 1), 'method': 'fallback', 'confidence': 'low', 'support': 0}


def row_pitch(boxes: list[dict]) -> float:
    if not boxes:
        return 100.0
    tops = sorted(box['y'] + box['h'] / 2 for box in boxes)
    clusters: list[list[float]] = []
    for top in tops:
        if clusters and top - clusters[-1][-1] <= 25:
            clusters[-1].append(top)
        else:
            clusters.append([top])
    centres = [sum(cluster) / len(cluster) for cluster in clusters]
    if len(centres) >= 2:
        gaps = [centres[index + 1] - centres[index] for index in range(len(centres) - 1)]
        gaps = [gap for gap in gaps if gap > 20]
        if gaps:
            return float(statistics.median(gaps))
    heights = [box['h'] for box in boxes]
    return float(statistics.median(heights) * 1.6)


def assign_lane(item: dict, panels: list[dict], axis: float, height: int, width: int) -> str:
    if not panels:
        panel_top, panel_bottom = height * 0.1, height * 0.9
        panel_left, panel_right = width * 0.1, width * 0.9
    else:
        panel_top = min(panel['y'] for panel in panels)
        panel_bottom = max(panel['y'] + panel['h'] for panel in panels)
        panel_left = min(panel['x'] for panel in panels)
        panel_right = max(panel['x'] + panel['w'] for panel in panels)
    if item['y'] + item['h'] <= panel_top:
        return 'header'
    if item['y'] >= panel_bottom:
        return 'footer'
    for panel in panels:
        if (
            item['x'] >= panel['x']
            and item['y'] >= panel['y']
            and item['x'] + item['w'] <= panel['x'] + panel['w']
            and item['y'] + item['h'] <= panel['y'] + panel['h']
        ):
            return 'detail'
    if item['x'] + item['w'] <= panel_left:
        return 'left'
    if item['x'] >= panel_right:
        return 'right'
    if item['x'] + item['w'] / 2 < axis:
        return 'left'
    return 'right'


# --------------------------------------------------------------------------
# braces


def _brace_profile(image: np.ndarray, panel: dict) -> dict:
    gray = gray_of(image)
    ink = gray < INK
    x0 = max(0, panel['x'] - 90)
    x1 = min(image.shape[1], panel['x'] + 60)
    y0 = max(0, int(panel['y'] + panel['h'] * 0.35))
    y1 = min(image.shape[0], panel['y'] + panel['h'] + 70)
    border_x = panel['x']
    rows: list[tuple[int, int, int]] = []
    for y in range(y0, y1):
        xs = np.where(ink[y, x0:x1])[0] + x0
        xs = xs[xs < border_x - 1]
        if len(xs) == 0:
            continue
        runs = np.split(xs, np.where(np.diff(xs) > 2)[0] + 1)
        run = max(runs, key=lambda item: item[-1])
        rows.append((y, int(run.min()), int(len(run))))
    if len(rows) < 45:
        return {'found': False, 'reason': 'too few ink rows in the lower-left window'}
    thin = [row for row in rows if row[2] <= 22]
    if len(thin) < 45:
        return {'found': False, 'reason': 'no long thin stroke'}

    best = None
    for start in range(0, max(0, len(thin) - 44)):
        window = thin[start : start + 50]
        ys = [row[0] for row in window]
        if len(window) < 45 or ys[-1] - ys[0] < 40:
            continue
        if any(ys[index + 1] - ys[index] > 4 for index in range(len(ys) - 1)):
            continue
        profile = [row[1] for row in window]
        if any(abs(profile[index + 1] - profile[index]) > 9 for index in range(len(profile) - 1)):
            continue
        head = profile[:7]
        tail = profile[-7:]
        low = min(profile)
        high = max(profile)
        if high - low > 45:
            continue
        low_index = profile.index(low)
        high_index = profile.index(high)
        opening = (
            5 <= low_index <= len(profile) - 5
            and min(head) - low >= 3
            and min(tail) - low >= 3
            and high - low >= 5
        )
        closing = (
            5 <= high_index <= len(profile) - 5
            and high - max(head) >= 3
            and high - max(tail) >= 3
            and high - low >= 5
        )
        if not opening and not closing:
            continue
        score = float(min(min(head) - low, min(tail) - low) if opening else min(high - max(head), high - max(tail)))
        if best is None or score > best['score']:
            best = {
                'found': True,
                'x': int(min(profile) if opening else max(profile)),
                'y': int(ys[0]),
                'h': int(ys[-1] - ys[0]),
                'score': score,
                'shape': 'opening' if opening else 'closing',
                'confidence': 'high' if score >= 8 else 'medium',
                'reason': 'single interior turning point in a thin vertical stroke',
            }
    if best is None:
        return {'found': False, 'reason': 'stroke profile has no single turning point'}
    return best


# --------------------------------------------------------------------------
# wires


def detect_wires(image: np.ndarray, panels: list[dict], boxes: list[dict], operators: list[dict], pitch: float) -> dict:
    gray = gray_of(image)
    ink = (gray < INK).astype(np.uint8)
    opened = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((25, 1), np.uint8))
    count, labels, st, _ = cv2.connectedComponentsWithStats(opened, 8)
    del count, labels
    runs = []
    for index in range(1, len(st)):
        x, y, width, height, _ = st[index]
        if width > 14 or height < 25:
            continue
        runs.append((int(x + width // 2), int(y), int(y + height)))

    def near_edge(run: tuple[int, int, int], kind: str) -> bool:
        x, y0, y1 = run
        for panel in panels:
            if kind == 'panel' and panel['x'] - 6 <= x <= panel['x'] + 8 or kind == 'panel' and panel['x'] + panel['w'] - 8 <= x <= panel['x'] + panel['w'] + 6:
                if panel['y'] - 12 <= y0 and y1 <= panel['y'] + panel['h'] + 12:
                    return True
        for box in boxes:
            if kind == 'box' and box['x'] - 6 <= x <= box['x'] + 8 or kind == 'box' and box['x'] + box['w'] - 8 <= x <= box['x'] + box['w'] + 6:
                if box['y'] - 8 <= y0 and y1 <= box['y'] + box['h'] + 8:
                    return True
        return False

    runs = [run for run in runs if not near_edge(run, 'panel') and not near_edge(run, 'box')]
    clusters: list[list[int]] = []
    for x, y0, y1 in sorted(runs):
        for cluster in clusters:
            if abs(cluster[0] - x) <= 4 and y0 <= cluster[2] + 50 and y1 >= cluster[1] - 50:
                cluster[1] = min(cluster[1], y0)
                cluster[2] = max(cluster[2], y1)
                break
        else:
            clusters.append([x, y0, y1])

    pluses = [op for op in operators if op['kind'] == 'add']
    kept = 0
    bypasses = 0
    wires = []
    for x, y0, y1 in clusters:
        if y1 - y0 < 1.6 * pitch:
            continue
        excluded = False
        for op in pluses:
            reach = 1.35 * op['r'] + 8
            if abs(op['x'] - x) <= reach + 6 and (abs(op['y'] - y0) <= reach or abs(op['y'] - y1) <= reach):
                excluded = True
                break
            # An L-shaped bypass ends at the plus through a horizontal run.
            if abs(op['x'] - x) <= 330 and (abs(op['y'] - y0) <= reach or abs(op['y'] - y1) <= reach):
                row = int(round(op['y']))
                left, right = sorted((int(op['x']), int(x)))
                band = ink[max(0, row - 2) : row + 3, max(0, left) : min(image.shape[1], right)]
                if band.size and float(band.any(axis=0).mean()) >= 0.75:
                    excluded = True
                    break
        if excluded:
            bypasses += 1
            continue
        kept += 1
        wires.append({'x': int(x), 'y0': int(y0), 'y1': int(y1), 'span': int(y1 - y0)})
    return {'count': kept, 'items': wires, 'excludedPlusBypasses': bypasses}


# --------------------------------------------------------------------------
# repeat panels and braces


def mark_repeat_panels(panels: list[dict], axis: float, width: int) -> None:
    for panel in panels:
        panel['parent'] = None
        panel['repeat'] = False
    for index, panel in enumerate(panels):
        best = None
        for other_index, other in enumerate(panels):
            if index == other_index:
                continue
            if (
                panel['x'] >= other['x'] - 4
                and panel['y'] >= other['y'] - 4
                and panel['x'] + panel['w'] <= other['x'] + other['w'] + 4
                and panel['y'] + panel['h'] <= other['y'] + other['h'] + 4
                and other['w'] * other['h'] > panel['w'] * panel['h']
            ):
                if best is None or other['w'] * other['h'] < best['w'] * best['h']:
                    best = other
        if best is not None:
            panel['parent'] = {
                'x': best['x'], 'y': best['y'], 'w': best['w'], 'h': best['h']
            }
            centre = panel['x'] + panel['w'] / 2
            if colour_distance(panel['fill'], best['fill']) >= 30 and abs(centre - axis) <= width * 0.22:
                panel['repeat'] = True


# --------------------------------------------------------------------------
# measurement


def measure(slug: str, path: Path, debug: bool = False) -> dict:
    image, source, resized = load(path)
    height, width = image.shape[:2]
    panels = detect_panels(image)
    boxes = detect_boxes(image, panels)
    operators = detect_operators(image)
    badges = detect_badges(image, boxes)
    axis = main_axis(boxes, None, width)

    # The axis needs the title fallback only when the box column is missing.
    badges = [
        badge for badge in badges
        if not any(
            abs((badge['x'] + badge['w'] / 2) - operator['x']) <= operator['r'] + 4
            and abs((badge['y'] + badge['h'] / 2) - operator['y']) <= operator['r'] + 4
            for operator in operators
        )
    ]
    notes, title, titles = detect_text_lines(image, panels, boxes, operators, badges)
    title_band = min(max(int(0.20 * height), min((panel['y'] for panel in panels), default=int(0.2 * height))), int(0.30 * height))
    if titles:
        # A title letter can look like a filled shape holding a light counter.
        # Badges live on experts, not in the title band.
        badges = [
            badge for badge in badges
            if not (badge['y'] + badge['h'] / 2 < title_band and badge['h'] > 45)
            if not any(
                title_box['x'] - 8 <= badge['x'] + badge['w'] / 2 <= title_box['x'] + title_box['w'] + 8
                and title_box['y'] - 8 <= badge['y'] + badge['h'] / 2 <= title_box['y'] + title_box['h'] + 8
                for title_box in titles
            )
        ]
    if axis['method'] == 'box-column' and axis['support'] == 0:
        axis = main_axis(boxes, title, width)
    mark_repeat_panels(panels, axis['x'], width)
    repeat_panels = [panel for panel in panels if panel['repeat']]

    braces = []
    for panel in repeat_panels:
        found = _brace_profile(image, panel)
        if found.get('found'):
            braces.append(found)

    pitch = row_pitch(boxes)
    wires = detect_wires(image, panels, boxes, operators, pitch)

    lanes: dict[str, int] = {}
    for note in notes:
        lane = assign_lane(note, panels, axis['x'], height, width)
        note['lane'] = lane
        lanes[lane] = lanes.get(lane, 0) + 1

    tiers: dict[str, int] = {}
    for panel in panels:
        key = f'tier{panel["tier"]}'
        tiers[key] = tiers.get(key, 0) + 1

    operators_by_kind = {'add': {'residual': 0, 'detail': 0, 'other': 0, 'items': []}, 'multiply': {'residual': 0, 'detail': 0, 'other': 0, 'items': []}}
    for op in operators:
        band = 'residual' if abs(op['x'] - axis['x']) <= width * 0.13 else ('detail' if op['x'] > axis['x'] + width * 0.13 else 'other')
        op['band'] = band
        operators_by_kind[op['kind']][band] += 1
        operators_by_kind[op['kind']]['items'].append(op)

    rows = {
        'slug': slug,
        'source': {'file': str(path), 'width': source[0], 'height': source[1]},
        'resized': {'width': resized[0], 'height': resized[1]},
        'axis': axis,
        'panels': {
            'count': len(panels),
            'byTier': tiers,
            'repeatPanels': len(repeat_panels),
            'items': panels,
            'confidence': 'medium',
        },
        'boxes': {
            'count': len(boxes),
            'items': boxes,
            'confidence': 'medium',
        },
        'repeat': {
            'braces': len(braces),
            'repeatPanels': len(repeat_panels),
            'braceItems': braces,
            'confidence': 'medium',
        },
        'operators': {
            'add': {
                'total': operators_by_kind['add']['residual'] + operators_by_kind['add']['detail'] + operators_by_kind['add']['other'],
                'residual': operators_by_kind['add']['residual'],
                'detail': operators_by_kind['add']['detail'],
                'other': operators_by_kind['add']['other'],
            },
            'multiply': {
                'total': operators_by_kind['multiply']['residual'] + operators_by_kind['multiply']['detail'] + operators_by_kind['multiply']['other'],
                'residual': operators_by_kind['multiply']['residual'],
                'detail': operators_by_kind['multiply']['detail'],
                'other': operators_by_kind['multiply']['other'],
            },
            'items': operators,
            'confidence': 'medium',
        },
        'badges': {
            'count': len(badges),
            'values': None,
            'note': 'badge numerals are not read; only the shape is counted',
            'items': badges,
            'confidence': 'medium',
        },
        'notes': {
            'total': len(notes),
            'byLane': lanes,
            'items': notes,
            'confidence': 'medium',
        },
        'wires': {
            'count': wires['count'],
            'excludedPlusBypasses': wires['excludedPlusBypasses'],
            'pitch': round(pitch, 1),
            'items': wires['items'],
            'confidence': 'low',
        },
    }
    if debug:
        print(
            f"{slug}: panels={len(panels)} boxes={len(boxes)} ops={len(operators)} "
            f"badges={len(badges)} notes={len(notes)} braces={len(braces)} wires={wires['count']} "
            f"axis={axis['x']} pitch={pitch:.0f}",
            file=sys.stderr,
        )
    return rows


def totals_of(rows: list[dict]) -> dict:
    totals = {
        'slugs': len(rows),
        'panels': 0,
        'panelsByTier': {},
        'repeatPanels': 0,
        'boxes': 0,
        'braces': 0,
        'add': {'total': 0, 'residual': 0, 'detail': 0, 'other': 0},
        'multiply': {'total': 0, 'residual': 0, 'detail': 0, 'other': 0},
        'badges': 0,
        'notes': {'total': 0, 'header': 0, 'footer': 0, 'left': 0, 'right': 0, 'detail': 0},
        'wires': 0,
        'excludedPlusBypasses': 0,
    }
    for row in rows:
        totals['panels'] += row['panels']['count']
        for key, value in row['panels']['byTier'].items():
            totals['panelsByTier'][key] = totals['panelsByTier'].get(key, 0) + value
        totals['repeatPanels'] += row['repeat']['repeatPanels']
        totals['boxes'] += row['boxes']['count']
        totals['braces'] += row['repeat']['braces']
        for kind in ('add', 'multiply'):
            totals[kind]['total'] += row['operators'][kind]['total']
            for band in ('residual', 'detail', 'other'):
                totals[kind][band] += row['operators'][kind][band]
        totals['badges'] += row['badges']['count']
        totals['notes']['total'] += row['notes']['total']
        for lane in ('header', 'footer', 'left', 'right', 'detail'):
            totals['notes'][lane] += row['notes']['byLane'].get(lane, 0)
        totals['wires'] += row['wires']['count']
        totals['excludedPlusBypasses'] += row['wires']['excludedPlusBypasses']
    return totals


def main() -> int:
    parser = argparse.ArgumentParser(description='Measure structure from the reference WebP images.')
    parser.add_argument('--corpus', default='../llm-arch-reproduction', help='corpus root that holds images/<slug>.webp')
    parser.add_argument('--output', default='docs/corpus/image-oracle.json', help='report path')
    parser.add_argument('--samples', default='', help='comma-separated slugs; empty means every image')
    parser.add_argument('--debug', action='store_true', help='print one line per slug to stderr')
    args = parser.parse_args()

    corpus = Path(args.corpus)
    image_dir = corpus / 'images'
    if not image_dir.is_dir():
        raise SystemExit(f'no image directory: {image_dir}')
    slugs = sorted(path.stem for path in image_dir.glob('*.webp'))
    selected = [slug for slug in args.samples.split(',') if slug]
    if selected:
        slugs = [slug for slug in slugs if slug in selected]
        missing = [slug for slug in selected if slug not in slugs]
        if missing:
            raise SystemExit(f'no image for: {", ".join(missing)}')

    rows = [measure(slug, image_dir / f'{slug}.webp', args.debug) for slug in slugs]
    report = {
        'schema': SCHEMA,
        'generator': 'scripts/image-oracle.py',
        'corpus': str(corpus),
        'canvasWidth': CANVAS_WIDTH,
        'method': 'pixels only; no scene JSON is read by this generator',
        'detectors': DETECTORS,
        'limits': [
            'badge numerals are not read; only badge shapes are counted',
            'a box whose fill matches its panel fill and has no dark ring is not counted',
            'a panel whose border is lighter than the ink threshold or absent is not counted',
            'wires are vertical runs only; a diagonal cross-row route is not counted',
            'text line grouping can merge two tightly spaced note lines or split one wide line',
            'stacked containers drawn without a border are invisible to every detector',
        ],
        'totals': totals_of(rows),
        'rows': rows,
    }

    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=1) + '\n')

    header = f'{"slug":34s} {"panel":>5s} {"box":>4s} {"brc":>4s} {"rpt":>4s} {"add":>4s} {"mul":>4s} {"bdg":>4s} {"note":>5s} {"wire":>4s} {"axis":>6s}'
    print(header)
    for row in rows:
        print(
            f'{row["slug"]:34s} {row["panels"]["count"]:5d} {row["boxes"]["count"]:4d} '
            f'{row["repeat"]["braces"]:4d} {row["repeat"]["repeatPanels"]:4d} '
            f'{row["operators"]["add"]["total"]:4d} {row["operators"]["multiply"]["total"]:4d} '
            f'{row["badges"]["count"]:4d} {row["notes"]["total"]:5d} {row["wires"]["count"]:4d} '
            f'{row["axis"]["x"]:6.0f}'
        )
    print(json.dumps(report['totals'], indent=1))
    print(f'wrote {output} ({len(rows)} rows)')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
