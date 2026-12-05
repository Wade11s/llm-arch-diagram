#!/usr/bin/env python3
"""Rank installed font glyphs against the measured brace stamp.

Usage::

    uv run --project scripts/brace scripts/brace/glyphsearch.py --measure .pstack/repeat-brace-parity/measure

Reads the accepted brace box of one image named by ``--slug`` (default
``llama-3-8b``) from the measurement output, crops the stamp as the reference
mask, renders ``{`` (U+007B) from every face of every installed font file, and
scores each by IoU after resizing the glyph's ink box to the stamp's box.
"""

from __future__ import annotations

import argparse
import glob
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from braceink import luminance
from measure import load_rgb

FONT_DIRS = ['/System/Library/Fonts', '/System/Library/Fonts/Supplemental', '/Library/Fonts', os.path.expanduser('~/Library/Fonts')]
EM = 420


def font_files() -> list[str]:
    files: list[str] = []
    for folder in FONT_DIRS:
        for pattern in ('*.ttf', '*.otf', '*.ttc', '*.dfont'):
            files.extend(glob.glob(os.path.join(folder, pattern)))
    return sorted(files)


def faces(path: str) -> list[int]:
    if not path.lower().endswith(('.ttc', '.dfont')):
        return [0]
    try:
        from fontTools.ttLib import TTCollection

        with open(path, 'rb') as handle:
            collection = TTCollection(handle, lazy=True)
        return list(range(len(collection.fonts)))
    except Exception:
        return [0]


def face_name(path: str, index: int) -> str:
    try:
        from fontTools.ttLib import TTFont

        with open(path, 'rb') as handle:
            font = TTFont(handle, fontNumber=index, lazy=True)
        record = font['name'].getDebugName(4) or font['name'].getDebugName(1) or os.path.basename(path)
        return f'{record}'
    except Exception:
        return f'{os.path.basename(path)}#{index}'


def render(path: str, index: int, char: str = '{') -> np.ndarray | None:
    try:
        font = ImageFont.truetype(path, EM, index=index)
        image = Image.new('L', (EM * 4, EM * 3), 0)
        draw = ImageDraw.Draw(image)
        draw.text((EM, EM // 2), char, font=font, fill=255)
        data = np.asarray(image) >= 128
    except Exception:
        return None
    if not data.any():
        return None
    ys, xs = np.nonzero(data)
    return data[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def iou(a: np.ndarray, b: np.ndarray) -> float:
    return float(np.logical_and(a, b).sum() / max(1, np.logical_or(a, b).sum()))


def resize(mask: np.ndarray, width: int, height: int) -> np.ndarray:
    image = Image.fromarray(mask.astype(np.uint8) * 255).resize((width, height), Image.BILINEAR)
    return np.asarray(image) >= 128


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--measure', required=True)
    parser.add_argument('--slug', default='llama-3-8b')
    parser.add_argument('--corpus', required=True)
    parser.add_argument('--out', default='')
    parser.add_argument('--char', default='{')
    parser.add_argument('--codes', default='007B')
    args = parser.parse_args()
    rows = json.load(open(os.path.join(args.measure, 'landmarks.json')))
    row = next(r for r in rows if r['slug'] == args.slug)
    box = next(e for e in row['braces'] if e.get('accepted'))['brace']['box']
    rgb = load_rgb(os.path.join(args.corpus, 'images', f'{args.slug}.webp'))
    ink = luminance(rgb) < 45
    x0, y0, x1, y1 = (int(box[k]) for k in ('x0', 'y0', 'x1', 'y1'))
    stamp = ink[y0:y1, x0:x1]
    height, width = stamp.shape
    results = []
    codes = [int(c, 16) for c in args.codes.split(',')]
    for path in font_files():
        for index in faces(path):
            for code in codes:
                glyph = render(path, index, chr(code))
                if glyph is None or glyph.shape[0] < 8 or glyph.shape[1] < 4:
                    continue
                aspect = glyph.shape[1] / glyph.shape[0]
                results.append({
                    'code': f'U+{code:04X}',
                    'font': face_name(path, index),
                    'file': path,
                    'index': index,
                    'aspect': aspect,
                    'aspectRatio': aspect / (width / height),
                    'iou': iou(resize(glyph, width, height), stamp),
                })
    results.sort(key=lambda r: -r['iou'])
    if args.out:
        with open(args.out, 'w') as handle:
            json.dump(results, handle, indent=1)
    print(f'faces with U+007B: {len(results)}; stamp {width}x{height}; stamp aspect {width / height:.3f}')
    for r in results[:12]:
        print(f"iou={r['iou']:.3f} aspect={r['aspect']:.3f} x{r['aspectRatio']:.2f}  {r['code']}  {r['font']}")
    seen = set()
    for r in results:
        if r['code'] in seen:
            continue
        seen.add(r['code'])
        print(f"best {r['code']}: iou={r['iou']:.3f} aspect={r['aspect']:.3f} {r['font']}")
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
