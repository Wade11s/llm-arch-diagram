# Position syntax: the measured verdict

## Recommendation

**Keep the semantic model. Do not add a position field to `Operation` or `Stack`.**

The one number that decides it: **clean documents**. With the committed
documents as the unchanged base, the semantic control parses, checks, renders,
and verifies all 132 documents with zero diagnostics and zero findings. Free
placement renders 57, grid 6, anchored 4. A position field that fails to render
75 to 128 of the 132 known-good documents has not earned its place.

The alternatives also cost more to author for identical content: 888 to 1,106
position statements, +16.5 to +22.6 percent bytes, +18.1 to +18.6 percent
tokens. Feature fidelity falls for all three (0.7004 to 0.6849 / 0.6553 /
0.6962), so the override does not buy fidelity either.

The package should keep owning the geometry it owns today: the main axis, the
row y and gap table, stack panel extents, the detail band, note lanes, and wire
routing. The author keeps owning content and relative order.

## Command

```
bun .pstack/position-models/run.ts
```

- 132 scenes x 4 variants = 528 rows. 132 unique slugs per variant, none missing.
- `.pstack/position-models/results.json` is byte-identical across two runs. Wall clock is kept in
  `.pstack/position-models/timings.json`, outside the deterministic artifact.
- Control: semantic mean F1 **0.7004** against `docs/corpus/fidelity.json`
  **0.7004**, delta **0.0000** (gate: 0.001). 132/132 parse, check, render, and
  verify clean.
- Content gate: strip every `at`/`cell` field and the remainder is byte-identical
  to `docs/corpus/documents/<slug>.json` for all **528/528** rows. The 132
  semantic documents are byte-identical with the fields present too.
- Artifacts: `.pstack/position-models/results.json` (every row), `.pstack/position-models/timings.json` (per-row and per-variant
  wall clock), `variants/<name>/src` (generated per run).

## Matrix design

Base content is the committed document for every variant. The semantic variant
is that document unchanged; the other three add position fields only. Nothing is
added or removed: no nodes, panels, details, notes, residuals, or sides.

A committed Operation is matched to a scene box by element id first, then by the
exact text of the label (case and punctuation ignored). There is no fuzzy,
containment, token, or geometric fallback. Duplicate labels pair in document
order with boxes top to bottom, so six "FFN" operations take the first six "FFN"
boxes. A committed Stack is positioned only when every operation under it
matched and one scene panel contains the whole union.

A node with no confident match gets no position field. The package lays it out
as it does today. This is deliberate: inventing a coordinate for an unmeasured
node, or borrowing the semantic layout's coordinate, would hide the model's
coverage cost.

| Instrument fact | Value |
| --- | ---: |
| Scene boxes | 2,638 |
| Committed operations | 1,355 |
| Matched by element id | 2 |
| Matched by exact label | 1,012 |
| **Unmatched operations** | **341 / 1,355 (25.2%)** |
| Committed stacks | 264 |
| **Unmatched stacks** | **172 / 264 (65.2%)** |
| Documents with at least one unmatched node | 100 / 132 |
| Documents with no matched operation | 6 / 132 |
| Reference bodies expressible as swiglu or moe | 194 / 230 |
| Reference bodies not expressible (counted, never invented) | 36 (attention 15, mamba 12, linear-attention 4, hyper 3, conv 2) |
| Committed details / notes | 171 / 223 |

Unmatched labels are paraphrases, split lines, and annotation operations the
scene does not draw as a box: `Mamba-2` (33), `LatentMoE` (24), `Attention`
(12), `Sample input text` (11), `Grouped-query` (10), `attention` (10), `4 ×` /
`1 ×` / `3 ×` (28 combined), `MoE` (7). 148 distinct labels. The count is the
same for all four variants because matching is variant-independent.

## Diagnostics

Counts are `checkDiagram` diagnostics; findings are `verifyHtml`. `renderDiagram`
refuses a document with diagnostics, so findings were measured only on the
documents that rendered; the "docs verified" column is that subset.

| Variant | Total diagnostics | Clean docs | Render blocked | Docs verified (findings) | Overlap | Outside canvas | Crossing | Direction |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| semantic | 0 | 132 / 132 | 0 | 132 (0) | 0 | 0 | 0 | 0 |
| free | 1,133 | 57 / 132 | 75 | 57 (0) | 341 | 10 | 505 | 277 |
| grid | 3,075 | 6 / 132 | 126 | 6 (0) | 760 | 62 | 1,671 | 582 |
| anchored | 740 | 4 / 132 | 128 | 4 (0) | 264 | 4 | 326 | 146 |

No finding code fired on any document that rendered. The blocked documents were
never verified, so this says nothing about them.

## Feature fidelity

Per-family F1 from `scorePair`, mean of the nine families per row, then mean over
132 rows. Same harness as the committed corpus.

| Variant | nesting | repeat | residual | side | body | moe | note | crossrow | operator | Mean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| semantic | 0.883 | 0.827 | 0.689 | 0.559 | 0.723 | 0.687 | 0.410 | 0.000 | 0.738 | **0.7004** |
| free | 0.879 | 0.827 | 0.689 | 0.559 | 0.723 | 0.687 | 0.408 | 0.254 | 0.738 | 0.6849 |
| grid | 0.865 | 0.827 | 0.689 | 0.559 | 0.723 | 0.687 | 0.386 | 0.214 | 0.738 | 0.6553 |
| anchored | 0.883 | 0.827 | 0.689 | 0.559 | 0.723 | 0.687 | 0.406 | 0.281 | 0.738 | 0.6962 |

The only family the overrides gain is crossrow, because measured y positions make
some wires span reference rows. Nesting and note lanes lose more.

## Authoring cost

Bytes are `JSON.stringify(doc, null, 2)`; tokens are non-empty whitespace tokens;
placement statements are authored `at`/`cell` fields. Content is identical across
columns, so the delta is the syntax.

| Variant | Bytes total | Bytes vs control | Tokens total | Tokens vs control | Placement statements | Statements per doc |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| semantic | 560,471 | - | 42,854 | - | 0 | 0 |
| free | 653,161 | +16.5% | 50,596 | +18.1% | 1,106 | 8.4 |
| grid | 660,539 | +17.9% | 50,596 | +18.1% | 1,106 | 8.4 |
| anchored | 686,882 | +22.6% | 50,846 | +18.6% | 888 | 6.7 |

Anchored writes 218 fewer statements: stacks take none, and each document's first
matched operation has no earlier target.

## Wall time

Translation only (scene read, matching, deep clone, field attachment), 132
documents per variant. The artifact run is in `.pstack/position-models/timings.json`; ranges are across
two runs of the same command.

| Variant | Total ms (artifact run) | Range across runs | Mean ms/doc | p50 ms | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| semantic | 368.0 | 295.4 - 368.0 | 2.79 | 0.96 | 11.12 |
| free | 257.8 | 190.0 - 257.8 | 1.95 | 0.71 | 7.62 |
| grid | 279.6 | 151.4 - 279.6 | 2.12 | 0.59 | 13.04 |
| anchored | 207.8 | 134.1 - 207.8 | 1.57 | 0.51 | 7.96 |

All four variants do the same matching work; the field attachment is a few object
writes. The run-to-run range is larger than any between-variant difference, so
translation wall time is not a decision axis.

## Rejected models

**free — rejected on 75 / 132 documents failing to render.**
1,133 diagnostics: 341 `layout.overlap`, 10 `layout.outside-canvas`, 505
`connection.crossing`, 277 `connection.direction`. Of the 341 overlaps, 159 are
a detail panel or body landing on an authored panel, 119 are operation on
operation from natural box sizes differing from the reference rects, and 29 are
operation on residual. Cost recorded: the resolver needs a stack rule that
distinguishes panel position from child position; a parent coordinate must not be
translated onto children that already carry their own absolute coordinate (a
nested stack is otherwise moved twice). The shipped resolver places the panel
only.

**grid — rejected on 6 / 132 documents rendering.**
3,075 diagnostics: 760 `layout.overlap`, 62 `layout.outside-canvas`, 1,671
`connection.crossing`, 582 `connection.direction`. Of the 760 overlaps, 634 are
main-column: 235 operations land on a stack, 157 on a residual, 166 on another
operation. A cell's row y comes from the 90 px pitch while the layout still wraps
each panel around its children, so the two geometries disagree almost everywhere.
Cost recorded: grid needs column origins and a row pitch that `Metrics` does not
define. The `right` and `detail` columns had to be invented for the experiment;
they are not in the package's geometry vocabulary today.

**anchored — rejected on 4 / 132 documents rendering.**
740 diagnostics: 264 `layout.overlap`, 4 `layout.outside-canvas`, 326
`connection.crossing`, 146 `connection.direction`. It is the least destructive
override (fewest diagnostics, closest fidelity at 0.6962, fewest statements) and
the only one that preserves the reference's row order without a new coordinate
system. It still fails almost everywhere because `Stack` has no position field: a
container wraps its absolutely placed children and pulls its top edge over the
predecessor (162 of its 264 overlaps are stack-on-operation, 61%). Cost recorded:
the resolver needs a document-order registry and a new document-level diagnostic
surface in `src/layout.ts` (`anchor.unknown`); layout had never reported document
errors.

## Geometry the package owns in the recommended model

- Node x: centred on `metrics.canvas.axis`; node y: the flow cursor plus the gap
  table (`flow`, `block`, `panel`, `repeat`).
- Node size: the role table (height band, min width, inset, type size) plus
  measured text. No author pixel values.
- Stack panel: x from the children's half-extent plus the tier inset, y from the
  flow cursor, height from the content bottom plus padding. Nesting supplies the
  tiers.
- Residual: the add glyph position, its size, and the bypass lane, derived from
  the branch geometry.
- Detail: the right-band x, the vertical band against the anchor, the body
  layout, and the leader route.
- Note: the eight-way slot, avoidance, lane, leader route, and canvas clamp.
- Wires: ports, routes, detour, and markers.
- Canvas: width from metrics, height from content.

The author owns identity, role, label, flow order, nesting, residual grouping,
detail anchor, and the note's relative position. That is the split the
measurement says to keep.

## Costs and caveats

- Strict matching is the coverage limit. 25.2% of committed operations and 65.2%
  of stacks have no exact-text scene box; those nodes keep the package layout.
  A fuzzy matcher would raise coverage but would no longer be "the scene box of
  the same text", and it would let the instrument decide which reference box a
  paraphrase means.
- A stack is positioned only when all of its operations matched and one panel
  contains them. Partial matches would place a panel around children the layout
  still flows.
- `renderDiagram` refuses a document with diagnostics, so findings were only
  measured on the documents that rendered. A blocked document has no verify
  evidence either way.
- Part of each override's overlap count is an authored panel meeting the
  layout-owned detail band. The reference draws that as layering; the package
  treats panel bounds as solid. This convention does not explain grid, whose
  overlaps are main-column nodes against their own wrapped panels.
- Every variant delta is confined to `src/model.ts`, `src/author.ts`, `src/parse.ts`, and
  `src/layout.ts` under `.pstack/position-models/variants/<name>/src`; `.pstack/position-models/translate.ts` is one shared file.
- Nothing outside `.pstack/position-models/` changed.

## History

An earlier revision authored content from the scene instead of holding the
committed document fixed. It scored a semantic mean of 0.826 with 181
diagnostics and 71 blocked documents, because it rebuilt nearly everything the
oracle measures rather than the human selection in the corpus. That revision was
discarded; it is not the control in this matrix. Every number in this report is
from the unchanged committed documents.
