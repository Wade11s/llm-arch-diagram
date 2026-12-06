# Scene oracle

One measured scene per reference, taken from the reference HTML with a real
browser. This is the raw oracle for the corpus. `docs/corpus/census.json` and `docs/corpus/ledger.json`
are hypotheses built on top of it; this directory is the measurement itself.

## Run

```sh
bun run corpus:scene                      # all 132 rows
bun run corpus:scene -- --samples llama-3-8b,deepseek-v3
```

The corpus is external. Point `LLM_ARCH_CORPUS` or `--corpus` at
`../llm-arch-reproduction`. The script needs `ego-browser` and the reference
HTML files, not the images.

It writes two things.

- `docs/corpus/scene/<slug>.json` is committed and is the oracle.
- `.pstack/corpus-scene/<slug>/raw.json` is the browser dump before rounding and
  classification. It is not committed and lets the normalizer be rerun without
  a browser.

The script reuses `.pstack/corpus-scene/<slug>/raw.json` when it exists. Delete the artifact directory to
remeasure. A full run takes about 15 seconds.

## Method

Each page loads at its `repro-canvas` size with device pixel ratio 1. The
document awaits `document.fonts.ready` and two animation frames, then reads
`getBoundingClientRect()` and `getComputedStyle()` for every element under
`#canvas`. Rects are relative to the canvas box and scaled to a 2000px canvas;
every source canvas is already 2000 wide, so the scale is 1 in this corpus.

The measurement is the layout Chromium produced, not a reimplementation of CSS.
A page that needs a font this machine lacks will measure differently, the same
caveat as the font advance table.

## Schema

```json
{
  "schema": "llm-arch-diagram.corpus-scene/1",
  "slug": "llama-3-8b",
  "source": "reproduction/llama-3-8b/workbuddy__hy4flash-free.html",
  "title": "Llama 3 (8B)",
  "canvas": { "source": { "width": 2000, "height": 2091 }, "width": 2000, "height": 2091, "scale": 1 },
  "body": { "fontFamily": "...", "fontSize": 16, "color": "#000000", "fill": "#ffffff" },
  "elements": [
    {
      "i": 1,
      "parent": 0,
      "tag": "div",
      "id": "outer",
      "classes": ["panel", "round-lg"],
      "role": "panel",
      "depth": 0,
      "rect": { "x": 349, "y": 247, "width": 862, "height": 1604 },
      "style": { "fill": "#d5d5d5", "stroke": "#000000", "strokeWidth": 5, "radius": 58,
                 "color": "#000000", "fontSize": 38, "fontWeight": 400, "lineHeight": 38,
                 "letterSpacing": 0, "textAlign": "start", "opacity": 1, "zIndex": 1 },
      "text": "",
      "innerText": ""
    }
  ],
  "markers": [{ "id": "arrowhead", "width": 12, "height": 12, "refX": 11, "refY": 6,
                "orient": "auto", "units": "userSpaceOnUse", "d": "M0 0 L12 6 L0 12 Z", "fill": "#000000" }]
}
```

`i` is the element index in document order. `parent` is the nearest measured
ancestor. `text` is the element's own text; `innerText` is the rendered text of
the subtree. For an SVG box, `text` is the text of the sibling `<text>` elements
the box contains, because SVG draws text separately.

`style.fill` and `style.stroke` are six-digit hex or null. `style.dash` is the
dash pattern in pixels. `markerStart` and `markerEnd` appear only when the path
really carries a marker; `none` is omitted. `d` is the raw path.

`role` is derived, not authored:

| Role | Rule |
| --- | --- |
| `canvas` | The `#canvas` element. |
| `panel` | A large painted container that holds at least one box, or a large painted container with no box. HTML fills and SVG borders that draw the same rect are merged, and the duplicate is `decoration`. |
| `box` | A bordered rectangle with text and no bordered descendant; an SVG rect, circle, or ellipse under 120,000px² that owns text. |
| `badge` | A painted shape at most 100x70 whose contained text is a number, `shared`, or `routed`. |
| `operator` | A `+` or `×` glyph with a border or near-square box, or a small circle holding such a glyph or a two-segment glyph path. A glyph inside a box is text, not an operator. |
| `title` | Text at 80px or larger. |
| `label` | Any other text element outside a box. |
| `path` | An SVG path that is not a panel. |
| `svg-text`, `svg-shape` | SVG text and geometry. |
| `decoration` | Anything else, including merged panel duplicates. |

`depth` is the number of panels that geometrically contain the element. The
canvas and DOM wrappers never add a tier, so `depth + 1` is the visible panel
tier. A repeat panel inside an outer panel has `depth: 1`.

## What this oracle does not see

- Text inside a screenshot. The reference HTML supplies the text; the WebP does
  not. The image oracle is the second, independent measurement and cannot read
  labels.
- Body kinds as a library concept. `scripts/corpus-features.ts` classifies a
  detail panel from its contained part labels and operators into `swiglu`,
  `moe`, `attention`, `linear-attention`, `mamba`, `hyper`, `conv`, or none. The
  rule requires two part boxes, or two badges for MoE, and only detail-band
  panels qualify.
- Note boundaries as the model defines them. Consecutive text lines are
  clustered into one note when they share a column and sit within 1.6 line
  heights. A face where the model would use one note and the reference uses two
  is a real disagreement, not a measurement error, but the boundary is a
  judgement.
- Numeric MoE arity without badges. Some references write "1 shared + 8 routed"
  as prose inside the panel. The extractor reads both badges and that prose; an
  arity written outside the panel is missed.
- Body panels that are not drawn as a painted container. A body drawn with bare
  arrows and labels and no frame is not a panel, so its kind is not counted.

## Determinism

The scene bytes are a pure function of the corpus and the normalizer. A second
run over the committed `.pstack/corpus-scene/<slug>/raw.json` files produces identical bytes; the only
non-deterministic step is Chromium layout, which is stable for these static
pages on one machine. The regression check for this run is
`git status --short docs/corpus/scene` after `bun run corpus:scene`.
