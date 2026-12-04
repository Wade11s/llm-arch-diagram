# ADR 0001 — one component layer for 132 canvases

Status: accepted. Scope: `components/`. Nothing outside `components/` changes.

## Context

132 hand-written canvases, 17,243 elements, 607 distinct class names over 2,030
uses (448 used once), 372 colours, 155 radii, 53 strokes, 205 font sizes, 43
marker ids for 4 real arrowhead shapes, and 508 dashed connectors. Every canvas
is authored from scratch, so every canvas repeats the same eight shapes under a
different name. The gallery already carries a per-canvas fix table and a 13 KB
post-render layout normalizer to keep them consistent, which is the symptom: the
variation is in the data, and the repair is applied after the fact.

## Decisions and the numbers that made them

### 1. API shape — props object

| | props (A) | compound JSX (B) | JSON spec (C) |
|---|---|---|---|
| pages byte-identical | 5/5 | 5/5 | 5/5 |
| authoring lines (5 canvases) | 464 | 464 | 464 |
| props total / mean / max | **115 / 5.48 / 11** | 118 / 5.62 / 12 | 149 / 7.10 / 14 |
| tsc strict errors | 0 | 0 | 0 |
| deliberate mistakes caught | **5/5** | **5/5** | 4/5 |
| layer library LOC | **68** | 86 | 95 |
| edit radius (badge rule) | 1 file / 2 lines | 1 / 2 | 1 / 2 |

A wins on surface and precision at equal byte parity. C pays `kind` on 475 nodes
and a shared base on every spec (+34 props, +29.6% characters) for nothing
measurable. B ties A operationally and reads better (104 vs 148 over-width lines)
but costs 18 more library lines and a JSX toolchain; **if the layer is adopted
inside `united-astryx` (React 19 + Vite), B is the correct choice** and this
decision flips. That is the user's call, not mine.

Cost of A: +5.1% non-whitespace characters and 44 more over-width lines.

### 2. Backend — absolutely positioned HTML + CSS

| | HTML | pure SVG | hybrid |
|---|---|---|---|
| DOM nodes, 10 canvases | **1,165** | 1,298 | 1,522 |
| mean ΔE (CIE76) | **3.75** | 5.13 | 4.86 |
| SSIM | **0.918** | 0.875 | 0.884 |
| new text spill (vs baseline) | **0** | +23 | +4 |

SVG adds nodes and moves text into `text-anchor` approximations; its apparent
clean sheet on one overflow check comes from the checker skipping `<text>`, not
from the text fitting. Hybrid pays for two representations of every labelled box.
HTML is the only backend whose canvas bytes are the IR tree.

### 3. Geometry normalization — ship zero-change, offer L3, reject L4/L5

44-canvas stratified sample, one browser session, measured against an untouched
baseline. L0 is the control: same directory twice, 40/44 pixel-identical after
excluding 4 canvases where the renderer disagrees with itself.

| Level | rule | mean ΔE | SSIM | identical px | new spill | distinct font/radius/stroke |
|---|---|---|---|---|---|---|
| L0 | none | 0 | 1.000 | 100% | 0 | 98 / 101 / 36 |
| L1 | font ±2px, radius ±4px | 3.96 | 0.902 | 74.7% | +61 | 58 / 37 / 36 |
| L2 | 8-step fonts, radius ±8, strokes {2..6} | 4.20 | 0.894 | 74.6% | +59 | 8 / 23 / 5 |
| L3 | shared 6-step fonts, 7-step radii, same strokes | **4.29** | **0.891** | 74.4% | +65 | **6 / 7 / 5** |
| L4 | + panel positions to 4px | 4.99 | 0.868 | 73.7% | +65 | 6 / 7 / 5 |
| L5 | everything to 16px | 6.70 | 0.799 | 71.3% | +106 | 3 / 6 / 1 |

The curve is not linear and its knee is not where the declaration count suggests.
The first snap is the expensive one: any font change re-rasterizes every glyph, so
L1 already costs 3.96 ΔE. Moving from L1 to L3, which collapses 58→6 fonts and
37→7 radii, costs only +0.33 ΔE and −0.011 SSIM. L4 buys **zero** vocabulary for
+0.70 ΔE and −0.023 SSIM. That is the evidence for two rules: never snap
positions, and do not stop at L2 when L3 is nearly free.

Default is nevertheless L0: the operator's phase 1 bar is zero visual change, and
L3 costs 4.29 ΔE. L3 ships behind `LEVEL=normalized` with these numbers attached.

### 4. Granularity — primitives, not molecules

Primitives (8): 100% of 4,948 boxed elements expressible, 96.1% of all 17,243
including plumbing; `Box` alone covers 35.9% of boxed elements across 91 canvases.

Molecules add **+0 expressible elements**: every motif decomposes into primitives.
Their reach is real but narrow — FFNModule 86 canvases (65%) at 4.55× compression,
DashedAnnotation 89 canvases at 1.84×, ExpertGrid 47 canvases for 6.47% of boxed
elements, ReductionGlyph 1.00× (202 instances are 202 single glyphs), ResidualStack
36 canvases at 2.83%, BadgeCluster 15 canvases at 2.67%. Eight components reach
100%; fourteen reach 100% with six extra detectors. Molecules are rejected as
components; FFNModule and DashedAnnotation survive as compile-time sugar only.

### 5. Inventory source — code side authoritative

| source | primitives found | coverage of the corpus |
|---|---|---|
| code | 7 clusters / 8 components | complete (17,243 elements) |
| image | 1,238 flat blocks → 7 clusters | 72.5% fewer boxes than the code side |
| agreement | 1/7 clusters one-to-one, 2/7 nearest within tolerance | text: 7,194/7,707 OCR strings (93.3%) found in code |

Colour segmentation merges adjacent same-colour boxes, so the image side cannot
enumerate primitives: it confirms the big three (Box 246×60 vs 232×66 at Δ=0.25,
radius within 4px) and cannot see badges, glyphs or pills. The image side is a
check on Box/Label/Panel, not an inventory.

## Consequences

- One compiler replaces 132 hand-written pages: `30-ir/parse.mjs` (lossless, 132/132)
  → `50-layer` components → design pass → emitter. Byte identity with today's
  shipped pages is the gate, so the regression proof is exact rather than
  statistical.
- The hand-written whitespace must be carried until someone reformats all 132
  canvases once. In five canvases that is 536 whitespace-only text nodes plus 3
  multi-line tags; the compiler keeps a separator map (50 entries) and a raw
  attribute escape for them. Deleting that pass is a one-time reformat, and it
  changes no rendering, only bytes.
- The gallery's per-canvas fix table (`20-build/port-prepare.mjs` `FIXES`) and its
  13 KB post-render normalizer both stay as the ported design pass. They are the
  expensive part of the status quo, and the layer does not remove them: it makes
  them a build step with a byte gate instead of a runtime nudge.
- The measured renderer nondeterminism (24/34 identical in a control, up to 228k
  differing pixels otherwise) means any future pixel gate must pair captures
  inside one session, and the byte gate must stay primary.

## Rejected options

- **JSON spec (C)**: most surface (+29.6% props), weakest mistake detection (4/5).
- **Pure SVG**: more nodes, +23 new spills, metrics flattered by a blind spot.
- **Hybrid**: +31% DOM over HTML for no check improvement.
- **Molecule components**: no coverage gain, six more detectors to keep.
- **Image-derived inventory**: 72.5% undercount, cannot see small primitives.
- **L4/L5 snapping**: zero vocabulary for measurable damage.
