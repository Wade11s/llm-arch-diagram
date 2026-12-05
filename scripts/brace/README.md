# Brace measurement

These scripts measure the repeat brace on the evidence corpus and produce the
numbers and the outline the renderer ships. They read `images/<slug>.webp` from
the corpus. The measurement and candidate scripts write under the output
directory you name; `glyphsearch.py --out` names a file, and `outline.py
--write` updates the committed fixture. `images/` and `reproduction/` stay
untracked.

The scripts run in the shared uv environment declared by the root
`pyproject.toml` and `uv.lock` (Python 3.12, with numpy, scipy, scikit-image,
OpenCV, pillow, fontTools, and potracer). `scripts/uv.sh` runs a script in that environment,
which uv creates on first use:

```sh
./scripts/uv.sh scripts/brace/measure.py \
  --corpus ../llm-arch-reproduction --out .pstack/repeat-brace-parity/measure
```

## Scripts

`measure.py` finds the brace in every image as one ink component and records
its landmarks, the stroke width along its centre line, the lower-left outer
corner of the repeat panel, and the count next to it. `landmarks.json` holds one
row per image. An entry is accepted when the brace shape, the panel corner, and
the count all agree. `context-<n>.png` under `<out>/<slug>/` shows the accepted
detections with the brace box in red, the panel corner in magenta, and the count
in yellow.

`scripts/brace/landmarks.json` commits the brace box and panel corner for the
two `component:parity` samples. Regenerate the full measurement for other
analysis, and pass it to `component:parity` with `--landmarks`.

`candidates.py` scores shape families against the measured stamps. Each
candidate is placed by the panel-corner anchor and compared with the stamp ink
by IoU and by cusp and tip deviation in canvas px. It fits the placement rule
on the first 12 accepted images and validates it on the next 6.

`glyphsearch.py` renders `{` from every installed font face by default. Its
`--codes` option takes a comma-separated list of hex code points; the sweep
behind the report used `--codes 007B,FF5B,FE37,2774,23A7,23AB,23B0,2045,2983,1D404`.

`outline.py` traces the stamp with potrace and writes `scripts/brace-outline.json`
with `--write`, or exits 1 with `--check` when the fixture differs from a fresh
trace. `bun run brace:build` turns the fixture into `src/brace-outline.ts`.

## Scale

Canvas pixels follow the count digit height. The stamp is 98 by 134 px in 123 of
129 accepted images whatever the image width, so image width is not a scale. The
fit set's median digit height is 41 px, which is 31.3 canvas px at a count font
size of 44 px, so one canvas px is 1.31 image px.
