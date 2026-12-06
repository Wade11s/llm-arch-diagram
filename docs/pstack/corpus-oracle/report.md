# Corpus oracle run

Goal: move the 132 references from "a valid document can be authored" to
"reproducibility is mechanically measured". This run built the measuring
instruments, scored the corpus, tested the position syntax, ablated four
constructs, measured full parity, and ran five live holdouts. It did not change
`src/`.

## What landed

| Artifact | Path | What it proves |
| --- | --- | --- |
| Scene oracle | `docs/corpus/scene/<slug>.json` | 132 raw DOM/SVG measurements, 16,671 elements, 5.9MB |
| Feature harness | `scripts/corpus-features.ts` | Nine families, same function on both sides |
| Fidelity report | `docs/corpus/fidelity.json` and `docs/corpus/fidelity.md` | 132 documents scored against the scene |
| Image oracle | `docs/corpus/image-oracle.json` and `docs/corpus/image-oracle.md` | 132 pixel measurements, independent of the scene |
| Two-oracle check | `scripts/image-oracle-check.ts` | Agreement table, mean F1 0.769 |
| Position study | `docs/corpus/position-models.md` | Four models, 528 rows, recommendation |
| Construct ablation | `docs/corpus/ablation.md` | P1, P5, P6, P9, marginal F1 and line cost |
| Full parity | `docs/corpus/parity.json` and `docs/corpus/parity.md` | 132 SSIM rows, both distributions |
| Live holdout | `docs/corpus/holdout-live/` | Five fresh agents, 78.4 to 95.1 F1 |

## The measurement

The scene oracle loads each reference HTML in Chromium at its `repro-canvas`
size, device pixel ratio 1, waits for fonts, and records every element under
`#canvas`: bounds, computed style, text, hierarchy, path, and marker. It
normalizes to 2000px. Regenerating from the committed raw dumps is
byte-identical (`docs/corpus/scene` digest `1d65880b`). A full browser run is
about 15 seconds.

The nine families are multisets per slug, so precision and recall count items
and never need to pair across a document. The same function reads a scene and a
placed `DiagramDoc`.

## Baseline: 132 valid, not faithful

Every document is clean and none is feature-exact.

| Family | Items | P | R | F1 | Exact rows |
| --- | ---: | ---: | ---: | ---: | ---: |
| nesting | 534 | 98.4% | 80.1% | 88.3% | 73 |
| repeat | 328 | 96.7% | 72.3% | 82.7% | 89 |
| residual | 221 | 91.7% | 55.2% | 68.9% | 75 |
| side | 221 | 96.7% | 39.4% | 55.9% | 58 |
| body | 226 | 84.2% | 63.7% | 72.5% | 71 |
| moe | 142 | 79.5% | 62.7% | 70.1% | 95 |
| note | 627 | 95.3% | 26.2% | 41.1% | 0 |
| crossrow | 49 | 100.0% | 0.0% | 0.0% | 109 |
| operator | 408 | 86.2% | 64.2% | 73.6% | 44 |

Mean per-row F1 70.3%. Precision 0.84 to 1.00; recall 0.00 to 0.80. The
documents contain almost nothing false and omit a large share of the reference.
The largest gaps are side inputs (recall 0.39), notes (0.26), residuals (0.55),
and cross-row wiring (0.00). The package cannot express a wire between
non-adjacent main rows, so that family is a capability gap, not a translator
bug.

## Two independent oracles

The image oracle reads only the WebP: panels, boxes, repeat marks, operators,
badges, text blocks, wires, and the axis. It cannot read badge values, labels,
or body kinds.

| Feature | Image | Scene | P | R | F1 |
| --- | ---: | ---: | ---: | ---: | ---: |
| panels | 433 | 534 | 97.9% | 79.4% | 87.7% |
| boxes | 2101 | 2638 | 99.3% | 79.1% | 88.0% |
| repeat | 143 | 257 | 92.3% | 51.4% | 66.0% |
| add operators | 328 | 302 | 90.2% | 98.0% | 94.0% |
| multiply operators | 147 | 131 | 84.4% | 94.7% | 89.2% |
| badges | 526 | 378 | 59.7% | 83.1% | 69.5% |
| notes | 4505 | 2761 | 53.1% | 86.6% | 65.8% |
| wires | 648 | 298 | 40.4% | 87.9% | 55.4% |

The axis agrees within 40px on 127 of 132, median 1.6px. The operator agreement
also found a real scene bug: SVG operators were read as plain shapes, so arcee,
gpt-oss-20b and qwen3-6-35b-a3b had zero operators in the scene while the image
showed 3, 3 and 2. `sceneOperators` now pairs the circle with its glyph, and the
three rows agree.

Where the oracles disagree, the image report names the class: dense attention
masks as badges, prose glyphs as operators, note lines versus notes, and
coloured-outline boxes under the dark-ring rule.

## Position syntax

Same content, four position models, 132 rows each. A model that fails to render
75 to 128 of the 132 known-good documents has not earned its place.

| Model | Clean | Diagnostics | Mean F1 | Bytes | Statements |
| --- | ---: | ---: | ---: | ---: | ---: |
| semantic | 132/132 | 0 | 70.04 | - | 0 |
| free | 57/132 | 1,133 | 68.49 | +16.5% | 1,106 |
| grid | 6/132 | 3,075 | 65.53 | +17.9% | 1,106 |
| anchored | 4/132 | 740 | 69.62 | +22.6% | 888 |

Free placement produces 341 `layout.overlap`, 505 `connection.crossing`, 10
`layout.outside-canvas` and 277 `connection.direction`. Grid is worse. Anchored
is the least destructive and still fails 128 of 132. None buys feature fidelity.

`paint.order`: 0 findings on the 57 free-placement documents that rendered, 0 on
the grid and anchored documents that rendered, 0 on the semantic control. The
75 blocked free documents have no `verifyHtml` evidence, so for them paint order
is unproven, not passed.

Recommendation: keep the semantic model. The package owns the axis, row y and
gaps, stack extents, the detail band, note lanes, and routing. The author owns
identity, role, label, order, nesting, residual grouping, detail anchor, and the
note's relative position.

## Construct ablation

One fork, four constructs, switched on only where the scene shows the gap. Base
is the 132 committed documents.

| Condition | Mean F1 | Δ | Clean | Diagnostics |
| --- | ---: | ---: | ---: | ---: |
| base | 70.34 | - | 132/132 | 0 |
| P1 body.lanes | 70.36 | +0.02 | 132/132 | 0 |
| P5 operation.sides | 71.06 | +0.72 | 126/132 | 11 |
| P6 stack.panel | 70.34 | +0.00 | 132/132 | 0 |
| P9 note.beside | 71.60 | +1.26 | 130/132 | 2 |
| all four | 72.34 | +2.01 | 124/132 | 13 |

| Construct | Marginal | Applied | Net lines | Verdict |
| --- | ---: | ---: | ---: | --- |
| P1 body.lanes | +0.02 | 1/132 | 446 | too rare to pay for |
| P5 operation.sides | +0.72 | 53/132 | 29 | small positive, 11 diagnostics |
| P6 stack.panel | +0.00 | 0/132 | 73 | not measurable with a stack node |
| P9 note.beside | +1.26 | 70/132 | 28 | positive, cheapest |

P1 is measured with one harness adaptation: a lanes body is scored as its family.
Without it the same run is -0.02 because the frozen taxonomy has no `lanes`.
Only 1 of 132 documents holds a right-band detail on the attention node for a
lanes body to replace; the other 15 scene bodies have no panel to carry one.

P6 is not measurable: the corpus has 245 dashed frames, but no stack has a
frame's extent (best IoU 0.304), and dashing an existing stack redraws a panel
that is already counted. Making it measurable needs a group node, which is a
different construct.

No construct adds a diagnostic code. P5's 11 are boxes and wires the layout
never reserved room for. P9's 2 are a note-on-note overlap because the note
engine treats every panel as a blocker and `beside` must skip it.

The ledger proposes nine constructs. Four were built; the other five were not,
and this is the full table the budget decision needs. Requester counts are the
ledger's; the ledger lists three rejected alternatives per proposal.

| Proposal | Requesters | Measured here | Finding |
| --- | ---: | --- | --- |
| P1 body.lanes | 31 | +0.02, 1/132 | too rare to pay 446 lines |
| P2 body.sequence | 8 | absorbed by the P1 prototype | mamba bodies are a lane row in the P1 prototype; no separate measure |
| P3 body.streams | 9 | not built | 6 hyper bodies in the scene; four parallel rails are outside P1 |
| P4 moe.experts | 4 | not built | arity already matches 95/132; the two-badge body carries the value |
| P5 side.list | 31 | +0.72, 53/132 | 29 lines, 11 diagnostics |
| P6 panel.group | 9 | 0.00, 0/132 | unmeasurable without a group node; 245 frames, best stack IoU 0.30 |
| P7 column.second | 8 | not built | crossrow F1 0, 49 items; needs a new layout node, not a field |
| P8 palette.roleFills | 16 | not built | a pixel change; no feature family moves |
| P9 note.beside | 4 | +1.26, 70/132 | 28 lines, 2 diagnostics |

## Full parity

132 references, device pixel ratio 1, reference canvas. SSIM is
`1 - 2 * normalized distortion`, higher is better.

| Distribution | min | p25 | median | p75 | max | mean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Reference HTML vs WebP | 0.6951 | 0.7680 | 0.7865 | 0.8137 | 0.8822 | 0.7908 |
| Library vs WebP | 0.6172 | 0.7148 | 0.7353 | 0.7606 | 0.8179 | 0.7370 |
| Delta | -0.1290 | -0.0664 | -0.0518 | -0.0411 | -0.0095 | -0.0538 |

0 of 132 pass at epsilon 0. The epsilon that passes all 132 is 0.1290. The
19-representative report needed 0.1039; the full corpus is wider on both tails.
The reference recreation itself is 12 to 31 points below the WebP, so a library
score below 0.7865 is inside the measurement's own error.

## Live holdout

Five fresh agents, packed package, one image each, no scene, no recreation, no
existing document. All five used the recorder; 4 of 5 verify clean.

| Slug | Rounds | Tokens | Feature F1 | check | verify |
| --- | ---: | ---: | ---: | ---: | ---: |
| gpt-2-xl-1-5b | 2 | 461 | 83.0 | 0 | 0 |
| dory1-0-4b | 4 | 525 | 78.4 | 0 | 0 |
| gemma-4-12b | 3 | 510 | 94.7 | 0 | 0 |
| lfm3-1-7b | 2 | 490 | 84.6 | 0 | 0 |
| mistral-large-4 | 2 | 673 | 95.1 | 0 | 1 |

Mean F1 87.2. It is not comparable with 70.3: five small references and an
author who reads the image. Every author named the same limit: a plain
feed-forward body has no body kind, so `swiglu` forces an invented gate and
multiply. `mistral-large-4` put routed badge text at 2.92:1 with accent
`#f27200`; `renderDiagram` accepts it, `verifyHtml` reports it, and the CLI does
not run `verify`.

Authoring cost did not change because the surface did not. The live documents
are 461 to 673 pretty-printed tokens, mean 532. The previous run's documents
were 394 to 670, mean 545. Split by tier, where the tier is the number of body
drawings in the reference:

| Tier | Before (previous holdout) | After (live holdout) |
| --- | --- | --- |
| S, no body | 541, 670 tokens; 2 docs | 461 tokens; 1 doc |
| M, one or two bodies | 444 to 601 tokens, mean 528; 4 docs | 510, 525, 673 tokens, mean 569; 3 docs |
| L, three or more | none | 490 tokens; 1 doc |

Minutes are not comparable. The previous run's five minutes per document was
inferred from file stamps and its round count was reconstructed after the fact.
The live render spans are 0.07 to 5.87 minutes and exclude the thinking before
the first submission, so they are a lower bound. The comparable numbers are the
scorecard rounds: 2 to 4 per live document, 2 to 9 diagnostics over the run, 0
authored geometry numbers, 0 escape hatches, deterministic rerender.

## Decisions for the operator

1. Public vocabulary. P9 is the cheapest positive (+1.26, 28 lines). P5 is
   smaller and costs 11 diagnostics. P1 is too rare to pay 446 lines. P6 needs
   a group node before it can be measured. P4 arity already agrees on 95/132
   rows, P8 is a pixel change, P7 was not prototyped. No construct landed; the
   branch keeps the `/2` vocabulary.
2. Pixel epsilon. 0.1290 passes all 132; 0.0518 makes half the corpus pass at
   the reference median. The choice is a product decision.
3. CI cost. Scene run: ego-browser plus the external corpus, about 15 seconds.
   Fidelity run: committed scenes plus documents, a few seconds, no corpus.
   Neither is in `bun run check`. Adding fidelity makes any document edit a
   golden change; leaving it out keeps CI fast and unproven.

## Gates

`bun run check && bun run consumer:check` exited 0 on this tree. Full output:
`docs/pstack/corpus-oracle/final-gates.log`.

## Reproduce

```sh
bun run corpus:scene
bun run corpus:fidelity
bun run corpus:image
bun run corpus:image:check
bun scripts/corpus-parity-images.ts --artifacts .pstack/atlas-visual-parity/full
bun run corpus:parity:full
bun .pstack/position-models/run.ts
bun .pstack/construct-ablation/run.ts
bun scripts/authoring-scorecard.ts docs/corpus/holdout-live/runs/* --summary
```
