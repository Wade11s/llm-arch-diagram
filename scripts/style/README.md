# Style measurement

`measure.py` measures the reference images for
`skills/draw-llm-architecture/references/style.md`. It reads
`images/<slug>.webp` from the evidence corpus, sorts every image by height, and
takes `--samples` slugs at even index steps, so the sample spreads over canvas
heights instead of the alphabet. Per image it reports the image width and
height, the title ink height in the top band, the height of the main-column
boxes, and the top-to-top pitch between boxes that sit in one flow: a pitch
counts when the gap under a box is no taller than the box itself.

The script prints one JSON object on stdout and writes nothing.
`scripts/style-measure.mjs` runs it and merges the result into
`scripts/style-measurements.json`; that file is the only place the generated
reference may take a measured image number from.

The script runs in the shared uv environment declared by the root
`pyproject.toml` and `uv.lock`. `scripts/uv.sh` runs a script in that
environment, which uv creates on first use:

```sh
./scripts/uv.sh scripts/style/measure.py \
  --corpus ../llm-arch-diagram --samples 16
```

`--corpus` is the directory that holds `images/` and `reproduction/`, the same
directory the other evidence scripts take. `--samples` defaults to 16 and
`--verbose` prints one diagnostic line per image on stderr.

## Units

Lengths are image pixels, and every sample also carries a `canvas` copy in
reference-canvas pixels, divided by `width / 2000`. The corpus images are
uniform scalings of the 2000px reference canvas: for all 132 slugs the image
aspect reproduces the canvas height in the matching reproduction page to within
0.1%. `scripts/style-measure.mjs` asserts that agreement to 1% before it pools
the canvas values, so a cropped or rescaled image fails the measurement instead
of skewing it.

## What the numbers mean

- `titleGlyph` is the row extent of the tallest text line in the top band. A
  title row holds several glyph strokes and covers a wide share of the image,
  which is what separates it from a panel fill, a border, or an arrow shaft.
- `boxHeight` is the distance between two border lines that bracket a box
  interior. Two consecutive border lines count as a box when the fill or the
  label inside them differs from the panel fill around them.
- `pitch` is the distance between consecutive box tops after that filter, so a
  block gap larger than a box does not count as flow.

A page that hides its box borders (a black repeat panel with white labels) or
whose main column is not the densest stack of borders yields no value, and the
pool records a smaller `n` instead of a guess.
