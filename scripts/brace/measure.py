#!/usr/bin/env python3
"""Measure the repeat brace and its anchors in every corpus image.

Usage::

    uv run --project scripts/brace scripts/brace/measure.py \
        --corpus ../llm-arch-reproduction --out .pstack/repeat-brace-parity/measure

Per image the script lists every brace-shaped ink component, extracts its
landmarks and stroke profile, and locates two anchors: the lower-left outer
corner of the repeat panel and the bounding box of the repeat count. Every
landmark is reported in native pixels, relative to the panel corner, and in
2000px-canvas units under each scale reference.

The script reads the corpus and writes only under ``--out``.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
from typing import NamedTuple

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from skimage.morphology import skeletonize

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from braceink import (
    Box,
    component_boxes,
    dominant_color,
    fit_circle,
    iou,
    label,
    luminance,
    resample_path,
    skeleton_path,
    stroke_profile,
)

CANVAS_STROKE = 5.0
CANVAS_REPEAT_RADIUS = 65.0
CANVAS_WIDTH = 2000.0
CANVAS_DIGIT_HEIGHT = 31.3
PATH_SAMPLES = 48


def json_default(value):
    if isinstance(value, np.integer):
        return int(value)
    if isinstance(value, np.floating):
        return sanitize(value)
    if isinstance(value, np.ndarray):
        return value.tolist()
    raise TypeError(type(value))


def finite(value):
    """JSON for other languages: a non-finite float becomes null, never NaN."""

    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def sanitize(value):
    if isinstance(value, dict):
        return {key: sanitize(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [sanitize(item) for item in value]
    return finite(value)


def load_rgb(path: str) -> np.ndarray:
    return np.asarray(Image.open(path).convert('RGB')).astype(np.float64)


def brace_candidates(ink: np.ndarray) -> list[dict]:
    """Brace-shaped ink components: tall, light, and thin-stroked."""

    lab, count = label(ink)
    height, width = ink.shape
    found = []
    for index, box, size in component_boxes(lab, count):
        w, h = box.width, box.height
        if w < 12 or h < 12:
            continue
        if box.x0 <= 0 or box.y0 <= 0 or box.x1 >= width or box.y1 >= height:
            continue
        aspect = h / w
        density = size / (w * h)
        if not 1.0 <= aspect <= 2.0 or not 0.05 <= density <= 0.32:
            continue
        sub = lab[int(box.y0):int(box.y1), int(box.x0):int(box.x1)] == index
        half = ndi.distance_transform_edt(sub).max()
        if half > 0.22 * w:
            continue
        rows = np.nonzero(sub.any(axis=1))[0]
        thirds = [sub[int(rows[0] + k * h / 3):int(rows[0] + (k + 1) * h / 3) + 1] for k in range(3)]
        leftmost = [int(np.nonzero(part)[1].min()) if part.any() else 10**6 for part in thirds]
        cusp_like = leftmost[1] < leftmost[2] - 0.12 * w
        found.append({'label': index, 'box': box, 'size': int(size), 'aspect': float(aspect), 'density': float(density), 'maxHalfWidth': float(half), 'cuspLike': bool(cusp_like)})
    return found


def brace_landmarks(sub: np.ndarray, ox: int, oy: int) -> dict:
    ys, xs = np.nonzero(sub)
    box = Box(ox + xs.min(), oy + ys.min(), ox + xs.max() + 1, oy + ys.max() + 1)
    h, w = box.height, box.width
    left_edge = np.full(int(ys.max()) + 1, 10**6)
    for row in np.unique(ys):
        left_edge[row] = xs[ys == row].min()
    cusp_row = None
    for row in range(int(0.5 * h), min(int(h) - 1, int(0.8 * h))):
        if left_edge[row + 1] - left_edge[row] > 8 and left_edge[row] < 10**6:
            cusp_row = row
            break
    if cusp_row is None:
        band = (ys >= 0.5 * h) & (ys <= 0.75 * h)
        cusp_x = xs[band].min()
        cusp_rows = ys[band][xs[band] == cusp_x]
    else:
        window_rows = np.arange(max(0, cusp_row - int(0.15 * h)), cusp_row + 1)
        cusp_x = left_edge[window_rows].min()
        cusp_rows = window_rows[left_edge[window_rows] <= cusp_x]
    inner = (ys >= 0.3 * h) & (ys <= 0.58 * h)
    top_rows = ys == ys.min()
    bottom_rows = ys == ys.max()
    upper = ys < ys.min() + h / 2
    lower = ~upper
    profile = stroke_profile(sub)
    path = skeleton_path(skeletonize(sub))
    dist = ndi.distance_transform_edt(sub)
    points, widths = resample_path([(x + 0.5, y + 0.5) for y, x in path], [2.0 * dist[y, x] for y, x in path], PATH_SAMPLES)
    points[:, 0] += ox
    points[:, 1] += oy
    in_band = (points[:, 1] - box.y0 >= 0.5 * h) & (points[:, 1] - box.y0 <= 0.75 * h)
    cusp_index = int(np.flatnonzero(in_band)[np.argmin(points[in_band, 0])]) if in_band.any() else (int(np.argmin(points[:, 0])) if len(points) else 0)
    upper_index = int(np.argmax(points[:cusp_index + 1, 0])) if len(points) else 0
    lower_index = cusp_index + int(np.argmax(points[cusp_index:, 0])) if len(points) else 0

    def at(index: int) -> list[float]:
        return [float(points[index, 0]), float(points[index, 1]), float(widths[index])]

    return {
        'box': box.as_dict(),
        'size': int(sub.sum()),
        'cusp': [float(ox + cusp_x), float(oy + cusp_rows.mean() + 0.5)],
        'upperArmInnerEdge': [float(ox + xs[inner].max() + 1), float(oy + ys[inner][xs[inner] == xs[inner].max()].mean() + 0.5)],
        'upperTip': [float(ox + xs[top_rows].mean() + 0.5), float(box.y0)],
        'lowerTip': [float(ox + xs[bottom_rows].mean() + 0.5), float(box.y1)],
        'upperArmRight': float(ox + xs[upper].max() + 1),
        'upperArmRightY': float(oy + ys[upper][xs[upper] == xs[upper].max()].mean() + 0.5),
        'lowerArmRight': float(ox + xs[lower].max() + 1),
        'lowerArmRightY': float(oy + ys[lower][xs[lower] == xs[lower].max()].mean() + 0.5),
        'topRowInk': int(top_rows.sum()),
        'bottomRowInk': int(bottom_rows.sum()),
        'mirrorIoU': iou(sub, sub[::-1]),
        'profile': profile,
        'centerline': [[float(x), float(y), float(width)] for (x, y), width in zip(points, widths)],
        'centerlineCusp': at(cusp_index),
        'centerlineUpperBelly': at(upper_index),
        'centerlineLowerBelly': at(lower_index),
    }


def count_context(rgb: np.ndarray, brace: Box, brace_mask: np.ndarray) -> dict:
    """The count left of the brace's lower arm, in any colour."""

    height, width = rgb.shape[:2]
    window = Box(max(0, brace.x0 - 5 * brace.width), max(0, brace.y0 + 0.5 * brace.height), min(width, brace.x0 + 0.35 * brace.width), min(height, brace.y1 + 0.45 * brace.height))
    sub = rgb[int(window.y0):int(window.y1), int(window.x0):int(window.x1)]
    lum = luminance(sub)
    chroma = sub.max(axis=-1) - sub.min(axis=-1)
    background = float(np.median(lum))
    foreground = (np.abs(lum - background) > 45) | (chroma > 45)
    own = brace_mask[int(window.y0):int(window.y1), int(window.x0):int(window.x1)]
    foreground &= ~own
    lab, count = label(foreground)
    glyphs = [Box(b.x0 + window.x0, b.y0 + window.y0, b.x1 + window.x0, b.y1 + window.y0) for _, b, size in component_boxes(lab, count) if size >= 6]
    glyphs = [g for g in glyphs if g.y0 > window.y0 and g.y1 < window.y1 and g.height <= 0.5 * brace.height]
    result = {'window': window.as_dict(), 'backgroundLuminance': background, 'glyphCount': len(glyphs)}
    glyphs = [g for g in glyphs if g.x0 < brace.x0 + 0.2 * brace.width]
    if not glyphs:
        result['missing'] = 'count'
        return result
    tallest = max(g.height for g in glyphs)
    glyphs = sorted((g for g in glyphs if g.height >= 0.45 * tallest), key=lambda g: g.x0)
    nearest = max(range(len(glyphs)), key=lambda i: glyphs[i].x1)
    line_cy = glyphs[nearest].cy
    glyphs = [g for g in glyphs if abs(g.cy - line_cy) <= 0.3 * tallest]
    nearest = max(range(len(glyphs)), key=lambda i: glyphs[i].x1)
    cluster = [glyphs[nearest]]
    for glyph in reversed(glyphs[:nearest]):
        gap = cluster[-1].x0 - glyph.x1
        if gap > 0.8 * tallest or gap < -2:
            break
        cluster.append(glyph)
    glyphs = list(reversed(cluster))
    union = Box(min(g.x0 for g in glyphs), min(g.y0 for g in glyphs), max(g.x1 for g in glyphs), max(g.y1 for g in glyphs))
    colour = rgb[int(union.y0):int(union.y1), int(union.x0):int(union.x1)]
    mask = np.abs(luminance(colour) - background) > 45
    result.update({
        'box': union.as_dict(),
        'glyphs': [g.as_dict() for g in glyphs],
        'digitHeight': float(max(g.height for g in glyphs)),
        'color': [float(v) for v in colour[mask].mean(axis=0)],
    })
    return result


class Vote(NamedTuple):
    start: float
    run: float
    lines: int


def panel_context(rgb: np.ndarray, ink: np.ndarray, brace: Box, brace_mask: np.ndarray) -> dict:
    """The repeat panel whose lower-left outer corner the brace sits against."""

    unit = brace.height
    height, width = ink.shape

    def vote(start: int, stop: int, probe) -> Vote | None:

        ballots: dict[int, list[int]] = {}
        lines = 0
        for line in range(start, stop):
            found = probe(line)
            if not found:
                continue
            lines += 1
            for position, run in found:
                ballots.setdefault(position, []).append(run)
        if not ballots:
            return None
        best = max(ballots, key=lambda k: len(ballots[k]))
        if len(ballots[best]) < max(4, 0.35 * lines):
            return None
        near = [position for position in ballots if abs(position - best) <= 1]
        starts = [position for position in near for _ in ballots[position]]
        runs = [run for position in near for run in ballots[position]]
        return Vote(float(np.median(starts)), float(np.median(runs)), len(ballots[best]))

    def bottom_probe(x: int):
        found = []
        y = int(brace.y0 + 0.5 * unit)
        limit = min(height, int(brace.y1 + 0.6 * unit))
        while True:
            while y < limit and not ink[y, x]:
                y += 1
            if y >= limit:
                return found
            run = 0
            while y + run < height and ink[y + run, x]:
                run += 1
            found.append((y + run, run))
            if run > 0.5 * unit:
                return found
            y += run
            if len(found) >= 4:
                return found

    bottom = vote(int(brace.x1 + 0.15 * unit), int(brace.x1 + 1.2 * unit), bottom_probe)
    if bottom is None:
        return {'missing': 'panel border', 'bottom': None}
    bottom_outer, bottom_width = bottom.start, bottom.run
    rest = ink & ~brace_mask

    lowest = rest[max(0, int(bottom_outer) - 1), int(brace.x0 + 0.3 * brace.width):int(min(width, brace.x1 + 4 * unit))]
    hits = np.nonzero(lowest)[0]
    if hits.size == 0:
        return {'missing': 'panel corner', 'bottom': bottom}
    estimate = int(brace.x0 + 0.3 * brace.width) + hits.min() - 1.0 * unit
    ballots: dict[int, list[int]] = {}
    rows = range(max(0, int(bottom_outer - 3.0 * unit)), int(bottom_outer - 0.3 * unit))
    for y in rows:
        lo = max(0, int(estimate - 0.3 * unit))
        line = rest[y, lo:int(estimate + 1.0 * unit)]
        xs = np.nonzero(line)[0]
        if xs.size == 0:
            continue
        x = int(xs.min()) + lo
        run = 0
        while x + run < width and ink[y, x + run]:
            run += 1
        ballots.setdefault(x, []).append(run)
    if not ballots:
        return {'missing': 'panel left border', 'bottom': bottom}
    best = max(ballots, key=lambda k: len(ballots[k]))
    near = [x for x in ballots if abs(x - best) <= 1]
    left_outer = float(np.median([x for x in near for _ in ballots[x]]))
    left_width = float(np.median([run for x in near for run in ballots[x]]))
    left_share = len(ballots[best]) / max(1, sum(len(v) for v in ballots.values()))
    if left_width > 0.5 * unit or bottom_width > 0.5 * unit:
        border = 5.0
    else:
        border = (left_width + bottom_width) / 2
    corner = {'x': left_outer, 'y': bottom_outer}
    left, bottom = left_width, bottom_width

    points = []
    span = int(2.2 * unit)
    for y in range(max(0, int(corner['y'] - span)), max(0, int(corner['y'] - border - 2))):
        row = np.nonzero(rest[y, int(corner['x']) - 2:int(corner['x']) + span])[0]
        if row.size == 0:
            continue
        x = row.min() + int(corner['x']) - 2
        if x > corner['x'] + 2.5:
            points.append((x + 0.5, y + 0.5))
    circle = None
    if len(points) >= 8:
        pts = np.asarray(points, dtype=np.float64)
        for _ in range(4):
            cx, cy, radius = fit_circle(pts[:, 0], pts[:, 1])
            residuals = np.sqrt((pts[:, 0] - cx) ** 2 + (pts[:, 1] - cy) ** 2) - radius
            keep = np.abs(residuals) <= max(2.5, 3.0 * np.std(residuals))
            if keep.all() or keep.sum() < 8:
                break
            pts = pts[keep]
        circle = {'cx': float(cx), 'cy': float(cy), 'outerRadius': float(radius), 'innerRadius': float(radius - border), 'expectedCenter': [corner['x'] + radius, corner['y'] - radius], 'points': int(len(pts)), 'residualRms': float(np.sqrt(np.mean(residuals**2)))}

    window = Box(brace.x1 + 0.1 * unit, brace.y0 - 0.8 * unit, brace.x1 + 1.2 * unit, brace.y1)
    window = Box(max(0, window.x0), max(0, window.y0), min(width, window.x1), min(height, window.y1))
    colour = dominant_color(rgb, window)
    return {
        'fillColor': [float(v) for v in colour],
        'borderLeft': left,
        'borderBottom': bottom,
        'border': border,
        'corner': corner,
        'cornerCircle': circle,
        'samples': {'left': left, 'bottom': bottom, 'leftVoteShare': round(left_share, 2)},
    }


def context_score(brace: Box, panel: dict, count: dict) -> int:
    """How well the two anchors sit where a repeat brace needs them."""

    unit = brace.height
    score = 0
    if 'corner' in panel:
        dx = (brace.x0 - panel['corner']['x']) / unit
        dy = (panel['corner']['y'] - brace.y1) / unit
        if -1.2 <= dx <= 0.6 and -1.0 <= dy <= 0.8:
            score += 2
    if 'box' in count:
        ratio = count['digitHeight'] / unit
        gap = (brace.x0 - count['box']['x1']) / unit
        if 0.15 <= ratio <= 0.6 and -0.4 <= gap <= 1.5:
            score += 2
    return score


def annotate(rgb: np.ndarray, brace: dict, panel: dict, count: dict, path: str) -> None:
    box = Box.from_dict(brace['box'])
    unit = box.height
    height, width = rgb.shape[:2]
    view = Box(max(0, box.x0 - 4.5 * unit), max(0, box.y0 - 1.6 * unit), min(width, box.x1 + 2.2 * unit), min(height, box.y1 + 1.2 * unit))
    image = Image.fromarray(rgb[int(view.y0):int(view.y1), int(view.x0):int(view.x1)].astype(np.uint8))
    draw = ImageDraw.Draw(image)

    def point(x: float, y: float) -> tuple[float, float]:
        return (x - view.x0, y - view.y0)

    def rectangle(rect: Box, colour: str) -> None:
        x0, y0 = point(rect.x0, rect.y0)
        x1, y1 = point(rect.x1, rect.y1)
        draw.rectangle([x0, y0, x1, y1], outline=colour, width=2)

    rectangle(box, 'red')
    if 'corner' in panel:
        cx, cy = point(panel['corner']['x'], panel['corner']['y'])
        draw.line([(cx - 30, cy), (cx + 30, cy)], fill='magenta', width=2)
        draw.line([(cx, cy - 30), (cx, cy + 30)], fill='magenta', width=2)
    if 'box' in count:
        rectangle(Box.from_dict(count['box']), 'yellow')
    for key, colour in (('cusp', 'lime'), ('upperTip', 'blue'), ('lowerTip', 'blue')):
        x, y = point(*brace[key])
        draw.ellipse([x - 6, y - 6, x + 6, y + 6], outline=colour, width=2)
    scale = 420 / image.height
    image = image.resize((max(1, int(image.width * scale)), 420), Image.LANCZOS)
    image.save(path)


def canvas_frame(brace: dict, panel: dict, count: dict, scale: float) -> dict:
    """Landmarks in canvas px, anchored at the panel's lower-left outer corner.

    ``x`` grows right from the corner, ``y`` grows down from it (SVG
    orientation), so the brace box is reported the way the renderer places it.
    """

    box = brace['box']
    corner = panel.get('corner')
    out: dict = {'scale': scale}
    if corner:
        out['box'] = {
            'x': (box['x0'] - corner['x']) / scale,
            'y': (box['y0'] - corner['y']) / scale,
            'width': box['width'] / scale,
            'height': box['height'] / scale,
        }
        out['cornerInBox'] = {
            'x': (corner['x'] - box['x0']) / scale,
            'y': (corner['y'] - box['y0']) / scale,
        }
        for key in ('cusp', 'upperTip', 'lowerTip'):
            out[key] = [(brace[key][0] - corner['x']) / scale, (brace[key][1] - corner['y']) / scale]
    if 'box' in count:
        out['count'] = {
            'gap': (box['x0'] - count['box']['x1']) / scale,
            'digitHeight': count['digitHeight'] / scale,
            'centreBelowCusp': ((count['box']['y0'] + count['box']['y1']) / 2 - brace['cusp'][1]) / scale,
            'baselineBelowLowerTip': (count['box']['y1'] - brace['lowerTip'][1]) / scale,
        }
    return out


def measure(path: str, threshold: float) -> dict:
    rgb = load_rgb(path)
    lum = luminance(rgb)
    ink = lum < threshold
    result = {
        'file': os.path.basename(path),
        'width': int(rgb.shape[1]),
        'height': int(rgb.shape[0]),
        'threshold': threshold,
        'inkFraction': float(ink.mean()),
        'braces': [],
    }
    candidates = brace_candidates(ink)
    result['candidateCount'] = len(candidates)
    result['candidates'] = [{'box': c['box'].as_dict(), 'size': c['size'], 'density': c['density'], 'cuspLike': c['cuspLike']} for c in candidates]
    if not candidates:
        result['missing'] = 'brace'
        return result
    lab, _ = label(ink)
    ordered = [c for c in candidates if c['cuspLike']]
    fallback = [c for c in candidates if not c['cuspLike']]
    ordered = (sorted(ordered, key=lambda c: -c['size']) + sorted(fallback, key=lambda c: -c['size'])[:2])[:6]
    scored = []
    for candidate in ordered:
        box = candidate['box']
        brace_mask = lab == candidate['label']
        sub = brace_mask[int(box.y0):int(box.y1), int(box.x0):int(box.x1)]
        brace = brace_landmarks(sub, int(box.x0), int(box.y0))
        brace['cuspLike'] = candidate['cuspLike']
        panel = panel_context(rgb, ink, box, brace_mask)
        count = count_context(rgb, box, brace_mask)
        score = context_score(box, panel, count) + (2 if candidate['cuspLike'] else 0)
        entry = {'brace': brace, 'panel': panel, 'count': count, 'score': score, 'accepted': score >= 6}
        scales = {'imageWidth': result['width'] / CANVAS_WIDTH}
        if math.isfinite(panel.get('border', float('nan'))) and panel.get('border', 0) > 0:
            scales['border'] = panel['border'] / CANVAS_STROKE
        circle = panel.get('cornerCircle')
        if circle and circle['outerRadius'] > 0:
            scales['radius'] = circle['outerRadius'] / CANVAS_REPEAT_RADIUS
        if 'digitHeight' in count:
            scales['digit'] = count['digitHeight'] / CANVAS_DIGIT_HEIGHT
        entry['scale'] = scales
        entry['canvas'] = canvas_frame(brace, panel, count, scales.get('digit', float('nan')))
        scored.append(entry)
    scored.sort(key=lambda e: (-e['score'], -e['brace']['size']))
    result['braces'] = scored
    result['primary'] = scored[0]
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--corpus', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--samples', default='')
    parser.add_argument('--threshold', type=float, default=45.0)
    args = parser.parse_args()
    names = sorted(n for n in os.listdir(os.path.join(args.corpus, 'images')) if n.endswith('.webp'))
    if args.samples:
        wanted = set(args.samples.split(','))
        names = [n for n in names if n[:-5] in wanted]
    out = os.path.abspath(args.out)
    os.makedirs(out, exist_ok=True)
    rows = []
    for name in names:
        slug = name[:-5]
        path = os.path.join(args.corpus, 'images', name)
        try:
            result = measure(path, args.threshold)
        except Exception as error:
            result = {'file': name, 'error': repr(error), 'braces': []}
        result['slug'] = slug
        rows.append(result)
        for index, entry in enumerate(result.get('braces', [])[:3]):
            folder = os.path.join(out, slug)
            os.makedirs(folder, exist_ok=True)
            annotate(load_rgb(path), entry['brace'], entry['panel'], entry['count'], os.path.join(folder, f'context-{index}.png'))
    with open(os.path.join(out, 'landmarks.json'), 'w') as handle:
        json.dump(sanitize(rows), handle, indent=1, default=json_default)
    for result in rows:
        primary = result.get('primary')
        if not primary:
            print(f"{result['slug']:40s} MISSING {result.get('missing', result.get('error'))}")
            continue
        brace, panel, count = primary['brace'], primary['panel'], primary['count']
        box = brace['box']
        canvas = primary['canvas']
        cb = canvas.get('box', {})
        print(
            f"{result['slug']:40s} score={primary['score']} braces={len(result['braces'])} cands={result['candidateCount']} "
            f"box={box['width']:.0f}x{box['height']:.0f} wMax={brace['profile'].get('widthMax', 0):.1f} wMed={brace['profile'].get('widthMedian', 0):.1f} "
            f"mirror={brace['mirrorIoU']:.2f} border={panel.get('border', float('nan')):.1f} R={(panel.get('cornerCircle') or {}).get('outerRadius', float('nan')):.1f} "
            f"scale digit={primary['scale'].get('digit', float('nan')):.3f} width={primary['scale']['imageWidth']:.3f} border={primary['scale'].get('border', float('nan')):.3f} radius={primary['scale'].get('radius', float('nan')):.3f} | "
            f"canvas x={cb.get('x', float('nan')):.1f} y={cb.get('y', float('nan')):.1f} w={cb.get('width', float('nan')):.1f} h={cb.get('height', float('nan')):.1f} "
            f"gap={canvas.get('count', {}).get('gap', float('nan')):.1f} digitH={canvas.get('count', {}).get('digitHeight', float('nan')):.1f}"
        )
    return 1 if any('error' in result for result in rows) else 0


if __name__ == '__main__':
    raise SystemExit(main())
