#!/usr/bin/env python3
"""Score brace shape candidates against the measured stamps.

Usage::

    uv run --project scripts/brace scripts/brace/candidates.py \
        --measure .pstack/repeat-brace-parity/measure --corpus ../llm-arch-reproduction \
        --out .pstack/repeat-brace-parity/candidates

Every candidate is defined in canvas pixels inside its own box. For each sample
it is placed by the panel-corner anchor (``box = corner + offset``), rasterised
at the sample's digit-referenced scale on the native grid, and compared with the
stamp's ink: IoU plus the deviation of the cusp and both tips in canvas px.

Two placements are scored per candidate: ``fitted`` (the offset and scale that
maximise IoU for that sample, the shape family's ceiling) and ``rule`` (one
offset and size for all samples, fitted on the fit set and applied to the
holdout, which is what a renderer can do).
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys

import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from braceink import fit_circle, luminance
from measure import brace_landmarks, load_rgb

CURRENT = {
    'points': [(28.09, 0), (1.09, 8), (-0.91, 29), (20.09, 39), (42.09, 50), (41.09, 65), (15.09, 75), (-6.91, 85), (-5.91, 105), (25.09, 121)],
    'box': (35.66, 121.0),
    'stroke': 7.0,
}
SS = 4


def cubic(p0, p1, p2, p3, t):
    p0, p1, p2, p3 = (np.asarray(p, dtype=np.float64) for p in (p0, p1, p2, p3))
    u = 1 - t
    return u**3 * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t**3 * p3


def current_centerline(samples=160):
    pts = np.asarray(CURRENT['points'], dtype=np.float64)
    out = []
    for i in range(0, len(pts) - 1, 3):
        for t in np.linspace(0, 1, samples // 3, endpoint=False):
            out.append(cubic(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], t))
    out.append(pts[-1])
    return np.asarray(out)


TRACE_FACTOR = 6


def trace_outline(lum_crop: np.ndarray, factor: int = TRACE_FACTOR, threshold: float | None = None, tolerance: float = 0.2):
    import potrace

    big = cv2.resize(lum_crop, (lum_crop.shape[1] * factor, lum_crop.shape[0] * factor), interpolation=cv2.INTER_CUBIC)
    cut = float(np.median(lum_crop)) / 2 if threshold is None else threshold
    path = potrace.Bitmap(big < cut).trace(turdsize=8, alphamax=1.3, opttolerance=tolerance)
    polys = []
    nodes = 0
    for curve in path:
        points = []
        start = (curve.start_point.x, curve.start_point.y)
        points.append(np.asarray(start))
        for segment in curve:
            nodes += 1
            end = np.array((segment.end_point.x, segment.end_point.y))
            if hasattr(segment, 'c1'):
                c1 = np.array((segment.c1.x, segment.c1.y))
                c2 = np.array((segment.c2.x, segment.c2.y))
                for t in np.linspace(0, 1, 14)[1:]:
                    points.append(cubic(np.asarray(start), c1, c2, end, t))
            else:
                points.append(end)
            start = segment.end_point
            start = (start.x, start.y)
        poly = np.asarray(points) / factor
        area = abs(cv2.contourArea(poly.astype(np.float32)))
        if 1000 <= area <= 2600:
            polys.append(poly)
    return polys, nodes


def polyline_outline(center: np.ndarray, widths: np.ndarray, samples_per_seg: int = 3):
    """Variable-width centre line as the union of capsules, returned as polygons."""

    polys = []
    for (a, wa), (b, wb) in zip(zip(center[:-1], widths[:-1]), zip(center[1:], widths[1:])):
        a = np.asarray(a)
        b = np.asarray(b)
        d = b - a
        length = np.hypot(*d)
        if length < 1e-6:
            continue
        n = np.array([-d[1], d[0]]) / length
        wa = max(wa, 0.6) / 2
        wb = max(wb, 0.6) / 2
        poly = [a + n * wa, b + n * wb, b - n * wb, a - n * wa]
        polys.append(np.asarray(poly))
    return polys


def raster(polys, width: int, height: int) -> np.ndarray:
    canvas = np.zeros((height * SS, width * SS), dtype=np.uint8)
    for poly in polys:
        pts = np.round(np.asarray(poly) * SS).astype(np.int32)
        cv2.fillPoly(canvas, [pts], 1, lineType=cv2.LINE_AA)
    small = canvas.reshape(height, SS, width, SS).mean(axis=(1, 3))
    return small >= 0.5


def raster_stroke(center: np.ndarray, stroke: float, width: int, height: int) -> np.ndarray:
    canvas = np.zeros((height * SS, width * SS), dtype=np.uint8)
    pts = np.round(np.asarray(center) * SS).astype(np.int32)
    radius = max(1, int(round(stroke * SS / 2)))
    cv2.polylines(canvas, [pts], False, 1, thickness=2 * radius, lineType=cv2.LINE_AA)
    for p in (pts[0], pts[-1]):
        cv2.circle(canvas, (int(p[0]), int(p[1])), radius, 1, -1, lineType=cv2.LINE_AA)
    small = canvas.reshape(height, SS, width, SS).mean(axis=(1, 3))
    return small >= 0.5


class Candidate:
    def __init__(self, name: str, kind: str, aspect: float, data=None):
        self.name = name
        self.kind = kind
        self.aspect = aspect
        self.data = data

    def mask(self, width: int, height: int) -> np.ndarray:
        if self.kind == 'stroke':
            center = current_centerline()
            center = center / np.array(CURRENT['box']) * np.array([width, height])
            return raster_stroke(center, CURRENT['stroke'] * height / CURRENT['box'][1], width, height)
        if self.kind == 'outline':
            polys = self.data
            sx = width / self.data_box[0]
            sy = height / self.data_box[1]
            return raster([p * np.array([sx, sy]) for p in polys], width, height)
        if self.kind == 'centerline':
            center = self.data[0] / self.data_box * np.array([width, height])
            widths = self.data[1] * (height / self.data_box[1])
            return raster(polyline_outline(center, widths), width, height)
        raise ValueError(self.kind)


def load_samples(measure_dir: str):
    rows = json.load(open(os.path.join(measure_dir, 'landmarks.json')))
    samples = []
    for row in rows:
        entry = next((e for e in row.get('braces', []) if e.get('accepted')), None)
        if entry is None:
            continue
        box = entry['brace']['box']
        signature = (box['width'], box['height'], entry['brace']['size'])
        samples.append({'slug': row['slug'], 'row': row, 'entry': entry, 'signature': signature})
    return samples


def stamp_mask(rgb: np.ndarray, box: dict, pad: int = 6) -> tuple[np.ndarray, dict]:
    """The brace's own ink component inside a padded window (neighbouring ink removed)."""

    from scipy import ndimage as ndi
    from braceink import label

    lum = luminance(rgb)
    ink = lum < 45
    x0, y0, x1, y1 = (int(box[k]) for k in ('x0', 'y0', 'x1', 'y1'))
    window = {'x': x0 - pad, 'y': y0 - pad, 'w': (x1 - x0) + 2 * pad, 'h': (y1 - y0) + 2 * pad, 'pad': pad}
    sub = ink[window['y']:window['y'] + window['h'], window['x']:window['x'] + window['w']]
    lab, count = label(sub)
    cx, cy = int(box['cuspX']) - window['x'], int(box['cuspY']) - window['y']
    keep = lab[cy, cx]
    if not keep:
        inner = lab[pad:pad + (y1 - y0), pad:pad + (x1 - x0)]
        values, counts = np.unique(inner[inner > 0], return_counts=True)
        keep = values[np.argmax(counts)] if values.size else 0
    return (lab == keep) if keep else sub, window


def shift(brace: dict, window: dict) -> dict:
    """Reference landmarks moved into window coordinates."""

    out = dict(brace)
    for key in ('cusp', 'upperTip', 'lowerTip'):
        out[key] = (brace[key][0] - window['x'], brace[key][1] - window['y'])
    out['box'] = dict(brace['box'])
    return out


def landmarks_of(mask: np.ndarray) -> dict:
    return brace_landmarks(mask, 0, 0)


def place_mask(mask: np.ndarray, window: dict, left: float, top: float) -> np.ndarray:
    """Put a candidate raster at continuous ``left``/``top`` on the window grid."""

    canvas = np.zeros((window['h'], window['w']), dtype=bool)
    h, w = mask.shape
    ox, oy = int(round(left)), int(round(top))
    sx0, sx1 = max(0, -ox), min(w, window['w'] - ox)
    sy0, sy1 = max(0, -oy), min(h, window['h'] - oy)
    if sx1 <= sx0 or sy1 <= sy0:
        return canvas
    canvas[oy + sy0:oy + sy1, ox + sx0:ox + sx1] = mask[sy0:sy1, sx0:sx1]
    return canvas


def place(candidate: Candidate, window: dict, corner: dict, scale: float, box: dict, cache: dict | None = None) -> np.ndarray:
    """Rasterise the candidate in canvas box ``box`` onto the stamp window grid."""

    w = int(round(box['width'] * scale))
    h = int(round(box['height'] * scale))
    left = corner['x'] + box['x'] * scale - window['x']
    top = corner['y'] + box['y'] * scale - window['y']
    if w < 2 or h < 2:
        return np.zeros((window['h'], window['w']), dtype=bool)
    key = (w, h)
    if cache is None:
        mask = candidate.mask(w, h)
    else:
        if key not in cache:
            cache[key] = candidate.mask(w, h)
        mask = cache[key]
    return place_mask(mask, window, left, top)


def iou(a: np.ndarray, b: np.ndarray) -> float:
    union = np.logical_or(a, b).sum()
    return float(np.logical_and(a, b).sum() / union) if union else 0.0


def deviation(mask: np.ndarray, ref: dict, window: dict | None = None) -> dict:
    """Landmark deltas in window px; the reference is shifted into the window."""

    mine = landmarks_of(mask)
    out = {}
    for key in ('cusp', 'upperTip', 'lowerTip'):
        dx = mine[key][0] - ref[key][0]
        dy = mine[key][1] - ref[key][1]
        out[key] = (round(float(dx), 1), round(float(dy), 1))
    b = mine['box']
    r = ref['box']
    out['box'] = (round(b['width'] - r['width'], 1), round(b['height'] - r['height'], 1))
    if window is not None:
        out['window'] = (window['x'], window['y'])
    return out


def fit_placement(candidate: Candidate, stamp: np.ndarray, window: dict, corner: dict, scale: float, start: dict) -> dict:
    """Best IoU over uniform scale and translation around the measured box."""

    cache: dict = {}

    def raster(w: int, h: int) -> np.ndarray:
        if (w, h) not in cache:
            cache[(w, h)] = candidate.mask(w, h)
        return cache[(w, h)]

    best = None
    for f, spans, step in ((np.arange(0.84, 1.28, 0.04), 14.0, 1.0), (np.arange(-0.04, 0.041, 0.01), 1.0, 0.25)):
        centre = {'x': start['x'], 'y': start['y'], 'f': 1.0}
        if best is not None:
            centre = {'x': best[1]['x'], 'y': best[1]['y'], 'f': best[1]['width'] / start['width']}
        for factor in f:
            w = int(round(start['width'] * centre['f'] * factor * scale))
            h = int(round(start['height'] * centre['f'] * factor * scale))
            mask = raster(max(2, w), max(2, h))
            for dx in np.arange(-spans, spans + 0.1, step):
                for dy in np.arange(-spans, spans + 0.1, step):
                    left = corner['x'] + (centre['x'] + dx) * scale - window['x']
                    top = corner['y'] + (centre['y'] + dy) * scale - window['y']
                    canvas = place_mask(mask, window, left, top)
                    score = iou(canvas, stamp)
                    if best is None or score > best[0]:
                        best = (score, {'x': centre['x'] + dx, 'y': centre['y'] + dy, 'width': start['width'] * centre['f'] * factor, 'height': start['height'] * centre['f'] * factor}, canvas)
    return {'iou': best[0], 'box': best[1], 'mask': best[2]}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--measure', required=True)
    parser.add_argument('--corpus', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--fit', type=int, default=12)
    parser.add_argument('--holdout', type=int, default=6)
    args = parser.parse_args()
    os.makedirs(args.out, exist_ok=True)
    samples = load_samples(args.measure)
    canonical = [s for s in samples if s['signature'] == (98, 134, 1844)]
    canonical.sort(key=lambda s: s['slug'])
    fit_set, holdout = canonical[:args.fit], canonical[args.fit:args.fit + args.holdout]
    rest = canonical[args.fit + args.holdout:]

    ref = fit_set[0]
    rgb = load_rgb(os.path.join(args.corpus, 'images', f"{ref['slug']}.webp"))
    stamp, window = stamp_mask(rgb, {**ref['entry']['brace']['box'], 'cuspX': ref['entry']['brace']['cusp'][0] + 1, 'cuspY': ref['entry']['brace']['cusp'][1]})
    brace = ref['entry']['brace']
    centre = np.asarray([[p[0], p[1]] for p in brace['centerline']])
    widths = np.asarray([p[2] for p in brace['centerline']])
    box_native = (brace['box']['width'], brace['box']['height'])
    origin = np.array([window['x'], window['y']])
    lum = luminance(rgb)[window['y']:window['y'] + window['h'], window['x']:window['x'] + window['w']]
    pad = window['pad']
    traced, nodes = trace_outline(lum)
    traced = [p - pad for p in traced]

    native_rule = {'dx': -38.0, 'dy': -98.0, 'width': 98.0, 'height': 134.0}
    report_nodes: dict = {}
    candidates = [
        Candidate('current-3-cubic-stroke7', 'stroke', CURRENT['box'][0] / CURRENT['box'][1]),
        Candidate('parametric-variable-width', 'centerline', box_native[0] / box_native[1], data=(centre - origin, widths)),
        Candidate('potrace-outline', 'outline', box_native[0] / box_native[1], data=traced),
    ]
    for tolerance in (1.0, 2.0, 4.0):
        simplified, count = trace_outline(lum, tolerance=tolerance)
        simplified = [p - pad for p in simplified]
        candidates.append(Candidate(f'potrace-tol{tolerance:g}', 'outline', box_native[0] / box_native[1], data=simplified))
        report_nodes[f'potrace-tol{tolerance:g}'] = count

    candidates[1].data_box = np.array(box_native)
    for candidate in candidates[1:]:
        candidate.data_box = np.array(box_native)

    report_nodes['potrace-outline'] = nodes
    report = {'fit': [s['slug'] for s in fit_set], 'holdout': [s['slug'] for s in holdout], 'potraceNodes': nodes, 'centerlineSamples': int(len(centre)), 'candidates': {}, 'nativeRule': {'rule': native_rule, 'rows': []}}
    for candidate in candidates:
        rows = {'fit': [], 'holdout': [], 'rest': []}
        for name, group in (('fit', fit_set), ('holdout', holdout)):
            for sample in group:
                image = load_rgb(os.path.join(args.corpus, 'images', f"{sample['slug']}.webp"))
                stamp_i, window_i = stamp_mask(image, {**sample['entry']['brace']['box'], 'cuspX': sample['entry']['brace']['cusp'][0] + 1, 'cuspY': sample['entry']['brace']['cusp'][1]})
                corner = sample['entry']['panel']['corner']
                scale = sample['entry']['scale']['digit']
                measured = sample['entry']['canvas']['box']
                fitted = fit_placement(candidate, stamp_i, window_i, corner, scale, measured)
                rows[name].append({
                    'slug': sample['slug'],
                    'scale': scale,
                    'measured': measured,
                    'fitted': {'iou': round(fitted['iou'], 3), 'box': {k: round(float(v), 1) for k, v in fitted['box'].items()}},
                    'fittedDeviation': deviation(fitted['mask'], shift(sample['entry']['brace'], window_i), window_i),
                })
        mean_fit = float(np.mean([r['fitted']['iou'] for r in rows['fit']]))
        rule = {k: float(np.median([r['measured'][k] for r in rows['fit']])) for k in ('x', 'y', 'width', 'height')}
        for name, group in (('fit', fit_set), ('holdout', holdout), ('rest', rest)):
            for index, sample in enumerate(group):
                image = load_rgb(os.path.join(args.corpus, 'images', f"{sample['slug']}.webp"))
                stamp_i, window_i = stamp_mask(image, {**sample['entry']['brace']['box'], 'cuspX': sample['entry']['brace']['cusp'][0] + 1, 'cuspY': sample['entry']['brace']['cusp'][1]})
                corner = sample['entry']['panel']['corner']
                scale = sample['entry']['scale']['digit']
                mask = place(candidate, window_i, corner, scale, rule)
                if name == 'rest':
                    rows[name].append({'slug': sample['slug'], 'scale': scale, 'measured': sample['entry']['canvas']['box']})
                row = rows[name][index]
                deviation_native = deviation(mask, shift(sample['entry']['brace'], window_i), window_i)
                row['rule'] = {
                    'iou': round(iou(mask, stamp_i), 3),
                    'deviationCanvasPx': {key: (round(value[0] / scale, 2), round(value[1] / scale, 2)) if isinstance(value, tuple) and len(value) == 2 and key != 'window' else value for key, value in deviation_native.items()},
                }
        summary = {
            'fittedIouMean': {'fit': round(mean_fit, 3), 'holdout': round(float(np.mean([r['fitted']['iou'] for r in rows['holdout']])), 3), 'rest': None},
            'fittedIouMin': {'fit': round(min(r['fitted']['iou'] for r in rows['fit']), 3), 'holdout': round(min(r['fitted']['iou'] for r in rows['holdout']), 3), 'rest': None},
            'ruleBox': {k: round(v, 2) for k, v in rule.items()},
            'ruleIou': {name: {'mean': round(float(np.mean([r['rule']['iou'] for r in rows[name]])), 3), 'min': round(min(r['rule']['iou'] for r in rows[name]), 3)} for name in rows},
            'rows': rows,
        }
        report['candidates'][candidate.name] = summary
        print(f"{candidate.name:30s} fitted IoU fit={summary['fittedIouMean']['fit']:.3f} (min {summary['fittedIouMin']['fit']:.3f}) holdout={summary['fittedIouMean']['holdout']:.3f} (min {summary['fittedIouMin']['holdout']:.3f}) | rule box={summary['ruleBox']} rule IoU fit={summary['ruleIou']['fit']['mean']:.3f} holdout={summary['ruleIou']['holdout']['mean']:.3f} rest={summary['ruleIou']['rest']['mean']:.3f} (min {summary['ruleIou']['rest']['min']:.3f})")
    report['potraceNodes'] = report_nodes
    stamp_candidate = candidates[3] if len(candidates) > 3 else candidates[2]
    for group in (fit_set, holdout, rest):
        for sample in group:
            image = load_rgb(os.path.join(args.corpus, 'images', f"{sample['slug']}.webp"))
            cusp = sample['entry']['brace']['cusp']
            stamp_i, window_i = stamp_mask(image, {**sample['entry']['brace']['box'], 'cuspX': cusp[0], 'cuspY': cusp[1]})
            scale = sample['entry']['scale']['digit']
            box = {'x': native_rule['dx'] / scale, 'y': native_rule['dy'] / scale, 'width': native_rule['width'] / scale, 'height': native_rule['height'] / scale}
            mask = place(stamp_candidate, window_i, sample['entry']['panel']['corner'], scale, box)
            report['nativeRule']['rows'].append({'slug': sample['slug'], 'iou': round(iou(mask, stamp_i), 3)})
    native_ious = np.array([r['iou'] for r in report['nativeRule']['rows']])
    print('native fixed-stamp rule (dx -38, dy -98, 98x134 px): IoU mean %.3f median %.3f min %.3f, share >= 0.85 %.2f, share < 0.3 %.2f' % (native_ious.mean(), np.median(native_ious), native_ious.min(), (native_ious >= 0.85).mean(), (native_ious < 0.3).mean()))
    worst = sorted(((r['rule']['iou'], r['slug']) for name in rows for r in report['candidates']['potrace-outline']['rows'][name]))[:8]
    print('worst rule IoU (potrace):', worst)
    with open(os.path.join(args.out, 'candidates.json'), 'w') as handle:
        json.dump(report, handle, indent=1, default=lambda v: v.tolist() if isinstance(v, np.ndarray) else float(v))
    print('potrace nodes', report_nodes, 'centerline samples', len(centre))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
