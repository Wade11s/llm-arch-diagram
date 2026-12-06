# Corpus evidence

This directory treats the 132 reference diagrams as one design space. It measures
what the references contain, what the package can express today, and how far a
render is from the image. The measurements are artifacts, not judgements; the
decisions they support are at the end.

The corpus is external. Point `LLM_ARCH_CORPUS` or `--corpus` at
`../llm-arch-reproduction`. The 132 references are `images/<slug>.webp` and
`reproduction/<slug>/workbuddy__*.html`.

## Run

```sh
bun run corpus:scene       # docs/corpus/scene/<slug>.json, 132 rows
bun run corpus:fidelity    # docs/corpus/fidelity.json, .md
bun run corpus:image       # docs/corpus/image-oracle.json, 132 rows
bun run corpus:image:check
bun run corpus:documents   # docs/corpus/documents/, the submitted 132 docs
bun run corpus:coverage    # the census-based coverage report
bun run corpus:ledger:check
bun scripts/corpus-parity-images.ts --artifacts .pstack/atlas-visual-parity/full
bun run corpus:parity:full
```

`corpus:scene` needs `ego-browser` and the reference HTML. The image oracle
needs the uv environment and the WebP files. Nothing in this directory needs
network access.

## 1. Scene oracle

`docs/corpus/scene/<slug>.json` is a Chromium measurement of every element under
`#canvas`: absolute rect, computed style, own and subtree text, hierarchy, SVG
path, and markers, normalized to a 2000px canvas. It does not read class names
to decide structure; classes are recorded, roles are derived from geometry,
paint, and border. `docs/corpus/scene/README.md` has the schema, the classifier,
and the limits.

The census and the ledger are hypotheses built on top of this measurement.
Where they disagree, this directory wins.

## 2. Feature fidelity

`scripts/corpus-features.ts` defines nine families and computes each as a
multiset of items per slug. The same function reads a scene and a placed
document, so precision and recall compare like with like.

| Family | Items | Precision | Recall | F1 | Exact rows |
| --- | ---: | ---: | ---: | ---: | ---: |
| nesting | 534 | 98.4% | 80.1% | 88.3% | 73/132 |
| repeat | 328 | 96.7% | 72.3% | 82.7% | 89/132 |
| residual | 221 | 91.7% | 55.2% | 68.9% | 75/132 |
| side | 221 | 96.7% | 39.4% | 55.9% | 58/132 |
| body | 226 | 84.2% | 63.7% | 72.5% | 71/132 |
| moe | 142 | 79.5% | 62.7% | 70.1% | 95/132 |
| note | 627 | 95.3% | 26.2% | 41.1% | 0/132 |
| crossrow | 49 | 100.0% | 0.0% | 0.0% | 109/132 |
| operator | 408 | 86.2% | 64.2% | 73.6% | 44/132 |

Mean per-row F1 70.3%. All 132 documents are clean: zero `checkDiagram`
diagnostics and zero `verifyHtml` findings. None matches all nine families.

The shape of the table is the finding. Precision is 0.84 to 1.00 everywhere;
recall is 0.00 to 0.80. The submitted documents contain almost nothing the
references do not, and they leave out a large share of what the references do.
The 132 valid documents are valid, not faithful.

`docs/corpus/fidelity.md` lists the per-row F1 distribution and the mismatched
families per slug. Six of the nine families have a per-row median of 100 because
most rows have no items of that family; the pooled table is the honest aggregate.
`docs/corpus/coverage.md` keeps the older census-key comparison for history; its
"31 of 132 feature-faithful" is a census-key count, not this measure.

## 3. Image oracle

`docs/corpus/image-oracle.json` measures the WebP alone: panels, boxes, repeat
marks, operators, badges, text blocks, wires, and the main axis. It never reads
the scene. `scripts/image-oracle-check.ts` scores the two oracles against each
other on the seven facts both can see.

| Feature | Image | Scene | Precision | Recall | F1 | Exact rows |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| panels | 433 | 534 | 97.9% | 79.4% | 87.7% | 64/132 |
| boxes | 2101 | 2638 | 99.3% | 79.1% | 88.0% | 25/132 |
| repeat | 143 | 257 | 92.3% | 51.4% | 66.0% | 56/132 |
| add operators | 328 | 302 | 90.2% | 98.0% | 94.0% | 112/132 |
| multiply operators | 147 | 131 | 84.4% | 94.7% | 89.2% | 111/132 |
| badges | 526 | 378 | 59.7% | 83.1% | 69.5% | 62/132 |
| notes | 4505 | 2761 | 53.1% | 86.6% | 65.8% | 0/132 |
| wires | 648 | 298 | 40.4% | 87.9% | 55.4% | 14/132 |

Mean F1 0.769. The main axis agrees within 40px on 127 of 132, median 1.6px.

The image oracle is a weaker instrument, and it says why. It cannot read a
badge value, a body kind, or a box label, so body kinds and MoE arity are out of
its reach. Its operator and badge counts include glyphs in prose and in dense attention
masks, which is the precision loss above. Its note count is text lines, not notes. Its panel count misses
dashed frames and nested panels. It still independently confirms the box
geometry and the axis, which is what the scene's strongest claims rest on.

## 4. Position syntax

Four prototypes over the real layout, each on the same 132 committed documents,
so the only difference is where geometry comes from. `.pstack/position-models/`
holds the harness and the full report; `docs/corpus/position-models.md` is the
committed copy.

| Model | Clean docs | Diagnostics | Mean F1 | Placement statements | Bytes vs control |
| --- | ---: | ---: | ---: | ---: | ---: |
| semantic (control) | 132/132 | 0 | 70.34 | 0 | - |
| free `at: {x, y}` | 57/132 | 1,133 | 68.78 | 1,106 | +16.5% |
| grid `cell: {col, row}` | 6/132 | 3,075 | 65.82 | 1,106 | +17.9% |
| anchored `at: {relativeTo, where}` | 4/132 | 740 | 69.91 | 888 | +22.6% |

**Recommendation: keep the semantic model.** Free placement fails to render 75
of the 132 known-good documents and produces 341 `layout.overlap`, 505
`connection.crossing`, 10 `layout.outside-canvas`, and 277
`connection.direction` diagnostics. Grid is worse. Anchored is the least
destructive and still fails 128 of 132. None buys feature fidelity; the overrides
lose nesting and note lanes, and gain only `crossrow` because measured y
coordinates happen to place some wires across reference rows.

The package keeps owning the axis, row y and gaps, stack extents, the detail
band, note lanes, and wire routing. The author keeps owning content and visual
order. The full ownership split is in the report.

The instrument's limit: 25.2% of committed operations and 65.2% of stacks have no
scene box with the same label, so their positions were left to the layout. This
weakens the free and anchored variants in their favour; with a fuzzy matcher they
would produce more overlaps, not fewer.

## 5. Construct ablation

Four constructs built on one throwaway fork, each switched on only where the
scene shows the gap. `.pstack/construct-ablation/` holds the harness;
`docs/corpus/ablation.md` is the committed copy. The baseline is the 132
committed documents, unchanged.

| Condition | Mean F1 | Δ | Clean rows | Diagnostics |
| --- | ---: | ---: | ---: | ---: |
| base | 70.34 | - | 132/132 | 0 |
| P1 body.lanes | 70.36 | +0.02 | 132/132 | 0 |
| P5 operation.sides | 71.06 | +0.72 | 126/132 | 11 |
| P6 stack.panel | 70.34 | +0.00 | 132/132 | 0 |
| P9 note.beside | 71.60 | +1.26 | 130/132 | 2 |
| all four | 72.34 | +2.01 | 124/132 | 13 |

Marginal is all-minus-one:

| Construct | Marginal F1 | Applied | Net source lines | New fields | Verdict |
| --- | ---: | ---: | ---: | ---: | --- |
| P1 body.lanes | +0.02 | 1/132 | 446 | 10 | tiny positive, 1 document |
| P5 operation.sides | +0.72 | 53/132 | 29 | 3 | small positive, 11 diagnostics |
| P6 stack.panel | +0.00 | 0/132 | 73 | 3 | unmeasured |
| P9 note.beside | +1.26 | 70/132 | 28 | 1 | positive, cheapest |

P1 is measured with one harness adaptation: a lanes body is scored as the family
it stands for, because the frozen taxonomy has no `lanes` entry. Without that
adaptation it scores -0.02. Even with it, only 1 of 132 documents holds a
detail on the attention node for a lanes body to replace; the other 15 scene
bodies have no panel to carry one. P6 is unmeasured because no committed stack
has the extent of a dashed group frame. The ablation can certify P9 and part of
P5; it can say P1 is too rarely applicable to pay 446 lines; it cannot certify
P6.

No construct adds a diagnostic code. P5's 11 diagnostics are boxes and wires the
layout never reserved room for. P9's 2 are a note-on-note overlap, because the
note engine treats every panel as a blocker and `beside` must skip it.

The full nine-row table is in `docs/pstack/corpus-oracle/report.md`. P2 is
absorbed by the P1 prototype, P3 and P7 were not built, P4 has little headroom
(arity already matches 95/132), and P8 is a pixel change with no feature signal.

## 6. Parity

`docs/corpus/parity.json` and `parity.md` carry all 132 references. SSIM is
`1 - 2 * normalized distortion` from `magick compare -metric SSIM`; higher is
better. Both images are compared at the reference canvas size.

| Distribution | min | p25 | median | p75 | max | mean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Reference HTML vs WebP | 0.6951 | 0.7680 | 0.7865 | 0.8137 | 0.8822 | 0.7908 |
| Library vs WebP | 0.6172 | 0.7148 | 0.7353 | 0.7606 | 0.8179 | 0.7370 |
| Delta | -0.1290 | -0.0664 | -0.0518 | -0.0411 | -0.0095 | -0.0538 |

At epsilon 0, 0 of 132 pass. The epsilon that passes all 132 is 0.1290. The
previous 19-representative report needed 0.1039; the full corpus is wider on
both tails.

The reference recreation sits 12 to 31 points below the WebP; that is the
measurement's own error. A library score below the reference's median is inside
that error and cannot be read as a content difference. The epsilon that would
pass every reference is the operator's call.

## 7. Holdout

Five fresh agents authored from the packed package and one image each, without
the scene, the recreations, or any existing document. `docs/corpus/holdout-live/`
holds the documents, the render logs, the scorecards, and the report.

| Slug | Rounds | Feature F1 | checkDiagram | verifyHtml |
| --- | ---: | ---: | ---: | ---: |
| gpt-2-xl-1-5b | 2 | 83.0 | 0 | 0 |
| dory1-0-4b | 4 | 78.4 | 0 | 0 |
| gemma-4-12b | 3 | 94.7 | 0 | 0 |
| lfm3-1-7b | 2 | 84.6 | 0 | 0 |
| mistral-large-4 | 2 | 95.1 | 0 | 1 |

Mean 87.2. The mean is not comparable with the 132-row 70.3: these are five
small references and an author who reads the image chooses features the
mechanical translator drops. Every author named the same blocking limit: a plain
feed-forward body has no body kind, so `swiglu` forces an invented gate and
multiply. `mistral-large-4` also shows a contrast hole: an accent palette of
`#f27200` puts routed badge text at 2.92:1, `renderDiagram` accepts it, and only
`verifyHtml` reports it.

## 8. Authoring cost

The live holdout documents are 461 to 673 pretty-printed whitespace tokens, mean
532. The previous run's five holdouts were 394 to 670, mean 545. The authoring
surface did not change in this run, so the difference is the sample, not a cost
change. Render-to-render spans were 0.07 to 5.87 minutes; that clock excludes the
thinking before the first submission, so it is a lower bound.

`bun scripts/authoring-scorecard.ts docs/corpus/holdout-live/runs/* --summary`
reports 2 to 4 rounds to zero, 2 to 9 diagnostics over the run, 0 authored
geometry numbers, 0 escape hatches, and a deterministic rerender for all five.

## What this does not prove

- The scene oracle is a measurement of this machine's Chromium and fonts. A
  different font stack measures different text widths.
- The body taxonomy is keyword-based. A body with unusual labels is `other`.
- The image oracle cannot read labels, so the two-oracle agreement covers
  geometry, not semantics.
- A holdout author's isolation is self-reported. The tools were not
  path-restricted.
- The constructs were measured in a fork. Nothing in `src/` changed, and no
  document uses them.

## Decisions for the operator

1. **Public vocabulary.** P9 is the cheapest positive (+1.26 F1, 28 lines).
   P5 is smaller and costs 11 diagnostics; P1 is the largest unmeasured bet
   (446 lines, 31 ledger requesters, 3 documents applied here); P6 cannot be
   measured until the document model has a group node. P4 arity already agrees
   on 86/132 rows, so its headroom is small. P8 role fills is a pixel change,
   not a feature change. P7 second column was not prototyped.
2. **Pixel epsilon.** Full 132-row parity is in `parity.md`. Pick the epsilon
   from that distribution, not from the 19 representatives.
3. **CI cost.** A scene run needs `ego-browser` and the external corpus and takes
   about 15 seconds; a fidelity run needs only the committed scene and documents
   and takes a few seconds. Neither is in `bun run check`. Adding the fidelity
   comparison to check makes any document edit a golden change; leaving it out
   keeps CI fast but unproven.
