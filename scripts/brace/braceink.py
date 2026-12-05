"""Ink measurement helpers for the repeat brace in the evidence corpus.

Every coordinate is a continuous pixel coordinate on the native image grid:
pixel ``i`` covers ``[i, i+1)``, so a bbox is ``[x0, x1) x [y0, y1)``.
"""

from __future__ import annotations

import dataclasses
import numpy as np
from scipy import ndimage as ndi
from skimage.morphology import skeletonize

EIGHT = np.ones((3, 3), dtype=bool)


@dataclasses.dataclass(frozen=True)
class Box:

    x0: float
    y0: float
    x1: float
    y1: float

    @property
    def width(self) -> float:
        return self.x1 - self.x0

    @property
    def height(self) -> float:
        return self.y1 - self.y0

    @property
    def cx(self) -> float:
        return (self.x0 + self.x1) / 2

    @property
    def cy(self) -> float:
        return (self.y0 + self.y1) / 2

    @classmethod
    def from_dict(cls, data: dict) -> 'Box':
        return cls(data['x0'], data['y0'], data['x1'], data['y1'])

    def as_dict(self) -> dict:
        return {
            'x0': self.x0,
            'y0': self.y0,
            'x1': self.x1,
            'y1': self.y1,
            'width': self.width,
            'height': self.height,
        }


def luminance(rgb: np.ndarray) -> np.ndarray:
    return 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]


def load(path: str) -> np.ndarray:
    from PIL import Image

    return np.asarray(Image.open(path).convert('RGB')).astype(np.float64)


def label(mask: np.ndarray) -> tuple[np.ndarray, int]:
    lab, count = ndi.label(mask, structure=EIGHT)
    return lab, int(count)


def component_boxes(lab: np.ndarray, count: int) -> list[tuple[int, Box, int]]:
    """One ``(label, box, pixel count)`` per component, sorted by pixel count."""

    if count == 0:
        return []
    sizes = ndi.sum(lab > 0, lab, index=np.arange(1, count + 1))
    slices = ndi.find_objects(lab)
    rows = []
    for index, size in enumerate(sizes):
        ys, xs = slices[index]
        rows.append((index + 1, Box(xs.start, ys.start, xs.stop, ys.stop), int(size)))
    rows.sort(key=lambda row: -row[2])
    return rows


def box_of_mask(mask: np.ndarray, x0: int = 0, y0: int = 0) -> Box | None:
    ys, xs = np.nonzero(mask)
    if ys.size == 0:
        return None
    return Box(x0 + xs.min(), y0 + ys.min(), x0 + xs.max() + 1, y0 + ys.max() + 1)


def crop(mask: np.ndarray, box: Box, pad: int = 0) -> tuple[np.ndarray, int, int]:
    """Sub-mask plus its origin, padded and clipped to the mask."""

    h, w = mask.shape
    x0 = max(0, int(np.floor(box.x0)) - pad)
    y0 = max(0, int(np.floor(box.y0)) - pad)
    x1 = min(w, int(np.ceil(box.x1)) + pad)
    y1 = min(h, int(np.ceil(box.y1)) + pad)
    return mask[y0:y1, x0:x1], x0, y0


def iou(a: np.ndarray, b: np.ndarray) -> float:
    union = np.logical_or(a, b).sum()
    if union == 0:
        return 0.0
    return float(np.logical_and(a, b).sum() / union)


def stroke_profile(mask: np.ndarray) -> dict:
    """Skeleton-restricted width profile of one thin component.

    ``distance`` is the Euclidean distance from each ink pixel to the nearest
    non-ink pixel, so a pixel on the centre line of a stroke of width ``w`` sits
    at ``w / 2``. Widths are therefore ``2 * distance`` at skeleton pixels.
    """

    if mask.sum() == 0:
        return {}
    distance = ndi.distance_transform_edt(mask)
    skeleton = skeletonize(mask)
    if not skeleton.any():
        return {}
    widths = 2.0 * distance[skeleton]
    ys, xs = np.nonzero(skeleton)
    order = np.argsort(ys)
    index = {
        'max': int(np.argmax(widths)),
        'min': int(np.argmin(widths)),
    }
    return {
        'skeletonPixels': int(skeleton.sum()),
        'widthMedian': float(np.median(widths)),
        'widthMax': float(widths.max()),
        'widthMaxAt': [int(xs[index['max']]), int(ys[index['max']])],
        'widthMin': float(widths.min()),
        'widthMinAt': [int(xs[index['min']]), int(ys[index['min']])],
        'widthByRow': [[int(y), float(widths[order][k])] for k, y in enumerate(ys[order])],
    }


def fit_circle(xs: np.ndarray, ys: np.ndarray) -> tuple[float, float, float]:
    """Algebraic least-squares circle: returns ``(cx, cy, r)``."""

    design = np.column_stack([2 * xs, 2 * ys, np.ones_like(xs)])
    target = xs**2 + ys**2
    solution, *_ = np.linalg.lstsq(design, target, rcond=None)
    cx, cy, constant = solution
    radius = np.sqrt(max(constant + cx**2 + cy**2, 0.0))
    return float(cx), float(cy), float(radius)


def median_border(mask: np.ndarray, box: Box, side: str, reach: int = 12) -> float:
    """Median border thickness along one straight side of a panel fill box.

    ``side`` is ``left`` or ``bottom``. For each row (or column) in the middle
    band of the fill box, the ink run is the span between the first and the last
    ink pixel within ``reach`` pixels outside the fill box. Rows whose span is
    not solid ink are skipped.
    """

    h, w = mask.shape
    runs = []
    if side == 'left':
        lo, hi = int(box.y0 + box.height * 0.25), int(box.y0 + box.height * 0.75)
        start = max(0, int(np.floor(box.x0)) - reach)
        stop = int(np.floor(box.x0)) + 1
        for y in range(lo, hi):
            row = mask[y, start:stop]
            xs = np.nonzero(row)[0]
            if xs.size == 0 or xs.size != xs.max() - xs.min() + 1:
                continue
            runs.append(float(xs.max() - xs.min() + 1))
    else:
        lo, hi = int(box.x0 + box.width * 0.25), int(box.x0 + box.width * 0.75)
        start = int(np.ceil(box.y1)) - 1
        stop = min(h, int(np.ceil(box.y1)) + reach)
        for x in range(lo, hi):
            column = mask[start:stop, x]
            ys = np.nonzero(column)[0]
            if ys.size == 0 or ys.size != ys.max() - ys.min() + 1:
                continue
            runs.append(float(ys.max() - ys.min() + 1))
    return float(np.median(runs)) if runs else float('nan')


def fill_region(rgb: np.ndarray, color: np.ndarray, tolerance: float, seed: tuple[int, int]) -> np.ndarray:
    """Connected region of pixels within ``tolerance`` of ``color`` at ``seed``."""

    distance = np.sqrt(((rgb - color) ** 2).sum(axis=-1))
    close = distance <= tolerance
    lab, _ = label(close)
    y, x = seed
    value = lab[y, x]
    if value == 0:
        return np.zeros_like(close)
    return lab == value


def dominant_color(rgb: np.ndarray, box: Box, bins: int = 16) -> np.ndarray:
    """Most common quantized colour in ``box`` (channel mean of its bucket)."""

    sub = rgb[int(box.y0):int(box.y1), int(box.x0):int(box.x1)].reshape(-1, 3)
    quantized = np.floor(sub / bins).astype(np.int64)
    keys = quantized[:, 0] * 4096 + quantized[:, 1] * 64 + quantized[:, 2]
    values, counts = np.unique(keys, return_counts=True)
    best = values[np.argmax(counts)]
    key_r, key_g, key_b = best // 4096, (best // 64) % 64, best % 64
    members = (quantized[:, 0] == key_r) & (quantized[:, 1] == key_g) & (quantized[:, 2] == key_b)
    return sub[members].mean(axis=0)


def skeleton_path(skeleton: np.ndarray) -> list[tuple[int, int]]:
    """Longest shortest-path through an 8-connected skeleton, top to bottom.

    Spurious spurs are dropped because only the two farthest endpoints and the
    pixels between them are kept. Returns ``(y, x)`` pixel coordinates.
    """

    pixels = list(zip(*np.nonzero(skeleton)))
    if not pixels:
        return []
    remaining = set(pixels)

    def neighbors(pixel: tuple[int, int]) -> list[tuple[int, int]]:
        y, x = pixel
        found = []
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy == 0 and dx == 0:
                    continue
                other = (y + dy, x + dx)
                if other in remaining:
                    found.append(other)
        return found

    def farthest(start: tuple[int, int]) -> tuple[list[tuple[int, int]], int]:
        distance = {start: 0}
        previous: dict[tuple[int, int], tuple[int, int]] = {}
        queue = [start]
        for pixel in queue:
            for other in neighbors(pixel):
                if other not in distance:
                    distance[other] = distance[pixel] + 1
                    previous[other] = pixel
                    queue.append(other)
        end = max(distance, key=distance.get)
        path = [end]
        while path[-1] != start:
            path.append(previous[path[-1]])
        return path[::-1], distance[end]

    endpoints = [pixel for pixel in pixels if len(neighbors(pixel)) == 1]
    if len(endpoints) < 2:
        endpoints = [pixels[0], pixels[-1]]
    best: tuple[list[tuple[int, int]], int] | None = None
    for endpoint in endpoints[:24]:
        path, length = farthest(endpoint)
        if best is None or length > best[1]:
            best = (path, length)
    path = best[0] if best is not None else [pixels[0]]
    if path[0][0] > path[-1][0]:
        path.reverse()
    return path


def resample_path(path: list[tuple[float, float]], widths: np.ndarray, count: int) -> tuple[np.ndarray, np.ndarray]:
    """Uniform arc-length resampling of a polyline with a per-point width."""

    points = np.asarray(path, dtype=np.float64)
    steps = np.sqrt(((points[1:] - points[:-1]) ** 2).sum(axis=1))
    keep = np.concatenate([[True], steps > 0])
    points = points[keep]
    widths = np.asarray(widths, dtype=np.float64)[keep]
    steps = np.sqrt(((points[1:] - points[:-1]) ** 2).sum(axis=1))
    cumulative = np.concatenate([[0.0], np.cumsum(steps)])
    total = cumulative[-1]
    if total == 0:
        return points, widths
    targets = np.linspace(0, total, count)
    x = np.interp(targets, cumulative, points[:, 0])
    y = np.interp(targets, cumulative, points[:, 1])
    w = np.interp(targets, cumulative, widths)
    return np.column_stack([x, y]), w
