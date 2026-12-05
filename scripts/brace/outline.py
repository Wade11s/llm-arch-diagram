#!/usr/bin/env python3
"""Trace the repeat brace stamp into the outline fixture the renderer ships.

Usage::

    uv run --project scripts/brace scripts/brace/outline.py \
        --measure .pstack/repeat-brace-parity/measure --corpus ../llm-arch-reproduction \
        --write scripts/brace-outline.json

The stamp is the brace ink of one accepted image (``--slug``, default
``llama-3-8b``). The luminance crop is upsampled six times, blurred with a
0.8 px Gaussian, cut at the ink/background midpoint, and traced with potrace.
The result is written in stamp pixels: the traced polygon is shifted and
scaled so its bounding box is exactly the measured ink box. The canvas block
records the canvas size of that box, which is the stamp divided by the fit
set's median count digit height over 31.3 canvas px. With ``--check`` the
script exits 1 when the fixture on disk differs from a fresh trace.
"""

from __future__ import annotations

import argparse
import json
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from braceink import luminance
from measure import load_rgb

FACTOR = 6
SIGMA = 0.8
ALPHAMAX = 1.3
TOLERANCE = 2.0
PAD = 8


def outline(rgb: np.ndarray, box: dict, ink: int) -> dict:
    import potrace

    x0, y0, x1, y1 = (int(box[k]) for k in ('x0', 'y0', 'x1', 'y1'))
    lum = luminance(rgb)[y0 - PAD:y1 + PAD, x0 - PAD:x1 + PAD]
    big = cv2.resize(lum, (lum.shape[1] * FACTOR, lum.shape[0] * FACTOR), interpolation=cv2.INTER_CUBIC)
    big = cv2.GaussianBlur(big, (0, 0), SIGMA * FACTOR)
    threshold = float(np.median(lum)) / 2
    curves = potrace.Bitmap(big < threshold).trace(turdsize=8, alphamax=ALPHAMAX, opttolerance=TOLERANCE)
    polygons = []
    for curve in curves:
        points = [np.array((curve.start_point.x, curve.start_point.y))]
        for segment in curve:
            end = np.array((segment.end_point.x, segment.end_point.y))
            if hasattr(segment, 'c1'):
                c1 = np.array((segment.c1.x, segment.c1.y))
                c2 = np.array((segment.c2.x, segment.c2.y))
                for t in np.linspace(0, 1, 24)[1:]:
                    u = 1 - t
                    points.append(u**3 * points[-1] + 3 * u * u * t * c1 + 3 * u * t * t * c2 + t**3 * end)
            else:
                points.append(end)
        polygons.append(np.asarray(points))
    # Potracer may trace the ink as holes in the background, so every closed
    # curve is a candidate; the brace is the one whose area matches its ink.
    areas = [abs(cv2.contourArea(p.astype(np.float32))) for p in polygons]
    keep = int(np.argmin([abs(area - ink) for area in areas]))
    points = polygons[keep]
    lo = points.min(axis=0) / FACTOR
    hi = points.max(axis=0) / FACTOR
    sx = (x1 - x0) / ((hi[0] - lo[0]))
    sy = (y1 - y0) / ((hi[1] - lo[1]))

    def mapped(point) -> tuple[float, float]:
        return ((point.x / FACTOR - lo[0]) * sx, (point.y / FACTOR - lo[1]) * sy)

    commands = []
    nodes = 0
    curve = curves[keep]
    start = mapped(curve.start_point)
    commands.append(f'M {start[0]:.2f} {start[1]:.2f}')
    for segment in curve:
        nodes += 1
        end = mapped(segment.end_point)
        if hasattr(segment, 'c1'):
            c1 = mapped(segment.c1)
            c2 = mapped(segment.c2)
            commands.append(f'C {c1[0]:.2f} {c1[1]:.2f} {c2[0]:.2f} {c2[1]:.2f} {end[0]:.2f} {end[1]:.2f}')
        else:
            commands.append(f'L {end[0]:.2f} {end[1]:.2f}')
    commands.append('Z')
    return {
        'source': {'file': None, 'box': {'x0': x0, 'y0': y0, 'x1': x1, 'y1': y1}},
        'stamp': {'width': x1 - x0, 'height': y1 - y0},
        'trace': {'factor': FACTOR, 'sigma': SIGMA, 'alphamax': ALPHAMAX, 'opttolerance': TOLERANCE},
        'nodes': nodes,
        'path': ' '.join(commands),
    }


CANVAS_DIGIT_HEIGHT = 31.3
FIT = 12


def canvas_box(rows: list[dict]) -> dict:
    """How the stamp's canvas size follows from the fit set's count digit height."""

    accepted = []
    for row in rows:
        entry = next((e for e in row.get('braces', []) if e.get('accepted')), None)
        if entry is None:
            continue
        box = entry['brace']['box']
        if (box['width'], box['height'], entry['brace']['size']) == (98, 134, 1844) and 'digitHeight' in entry['count']:
            accepted.append((row['slug'], entry['count']['digitHeight']))
    accepted.sort()
    fit = accepted[:FIT]
    scale = float(np.median([height for _, height in fit])) / CANVAS_DIGIT_HEIGHT
    return {
        'fitSet': [slug for slug, _ in fit],
        'digitHeightMedian': float(np.median([height for _, height in fit])),
        'referenceDigitHeight': CANVAS_DIGIT_HEIGHT,
        'scale': round(scale, 4),
        'width': round(98 / scale, 2),
        'height': round(134 / scale, 2),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--measure', required=True)
    parser.add_argument('--corpus', required=True)
    parser.add_argument('--slug', default='llama-3-8b')
    parser.add_argument('--fixture', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'brace-outline.json'))
    parser.add_argument('--write', action='store_true')
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    rows = json.load(open(os.path.join(args.measure, 'landmarks.json')))
    row = next(r for r in rows if r['slug'] == args.slug)
    entry = next(e for e in row['braces'] if e.get('accepted'))
    rgb = load_rgb(os.path.join(args.corpus, 'images', f'{args.slug}.webp'))
    result = outline(rgb, entry['brace']['box'], entry['brace']['size'])
    result['canvas'] = canvas_box(rows)
    result['source']['file'] = f'images/{args.slug}.webp'
    result['source']['method'] = 'scripts/brace/outline.py; ink box from scripts/brace/measure.py'
    text = json.dumps(result, indent=1) + '\n'
    if args.write:
        with open(args.fixture, 'w') as handle:
            handle.write(text)
        print(f'wrote {args.fixture}: {result["nodes"]} nodes, stamp {result["stamp"]["width"]}x{result["stamp"]["height"]}, path {len(result["path"])} chars')
        return 0
    if args.check:
        current = open(args.fixture).read() if os.path.exists(args.fixture) else ''
        if current != text:
            print(f'{args.fixture} differs from a fresh trace; rerun with --write')
            return 1
        print(f'{args.fixture} matches the trace')
        return 0
    print(text)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
