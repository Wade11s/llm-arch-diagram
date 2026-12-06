# Authoring freedom memo

Recommendation, and only a recommendation. Keep the semantic API as the default and ship nothing wider now, because this evidence does not support more. The one coordinate face in the ladder cost 266 authored numbers for the same diagram the semantic API places with none, and its edit failed inside the author's own fit assertion before the package checked anything. The freeform node went unused by the one author who had it. The four semantic slots are the only new freedom an author reached for, that author used one field of four, and it cost 33 transcript invocations and 14 diagnostics against the baseline's 8 and 0. Keep the instrument, keep the verifier, and keep the style reference as measurement rather than as a target. The questions it cannot settle, chiefly how wide the default should be and whether the base layer is worth exporting, stay with the operator.

## Settled by experiment

| claim | observed number and source |
| --- | --- |
| Recorded rounds are a lower bound on a cold author's work. | gemma records 3 author rounds with the first clean at round 1, while its transcript counts 10 invocations and the first clean invocation is 2. qwen records 7 author rounds and 8 invocations, first clean at 1 in both. `.pstack/authoring-freedom/diagrams/gemma-3-27b/scorecard.json` |
| Two cold authors each reached zero diagnostics with no authored geometry and no escape hatch. | 2 of 2 runs at 0 diagnostics, 0 geometry numbers, 0 escape hatches, 9 of 9 brief facts each, rubric 5 of 5 each, identical bytes on a second render. `.pstack/authoring-freedom/diagrams/gemma-3-27b/scorecard.json` and `.pstack/authoring-freedom/e1-grades.md` |
| A single well-formed label edit survived in 1 of 2 documents. | qwen survived on the first edit render, gemma did not, with one `connection.crossing`. `.pstack/authoring-freedom/diagrams/gemma-3-27b/scorecard.json` |
| The four semantic slots trade coordinates for wire routing. | 14 diagnostics (9 crossing, 4 direction, 1 missing field), 33 invocations, 4 recorded author rounds with the first clean at 3, 0 geometry numbers, one field used of four. `.pstack/authoring-freedom/qwen/a/scorecard.json` |
| The default-off freeform node went unused by the one author who had it. | 0 geometry numbers, 0 escape hatches, 6 author rounds with the first clean at 2, 27 diagnostics on the way. `.pstack/authoring-freedom/qwen/b/scorecard.json` |
| The public base layer costs at least 266 authored coordinate literals for the same diagram. | at least 266 coordinate literals (89 x, 111 y, 33 width, 33 height) under a counter that reads no other number, diagnostics unmeasured with the recorder exit 0 on every round, no determinism reading, edit failed at 443px in a 430px box. `.pstack/authoring-freedom/qwen/c/renders/edit/001.log` |
| The static verifier caught all eight known defects. | 8 of 8 tampers on one 36-node, 29-wire sample, 0 findings on both goldens, 8 fixtures. `.pstack/authoring-freedom/e3/recall.md` |
| Every number in the style reference carries a source tag. | 34 html metrics and 5 image metrics over 132 corpus pages, 48 numbers in the prose with 0 unsourced on an independent recount, and `bun run style:check` fails on a number that resolves to neither source. `scripts/style-measurements.json` |

## Left to the operator

| question | the options as they actually differ |
| --- | --- |
| How wide should the default freedom be? | Keep the semantic API as the only default and publish the slots as an opt-in addendum, or widen the default schema with the four slots (14 diagnostics and 33 invocations for one author in `.pstack/authoring-freedom/qwen/a`), or ship nothing wider at all. |
| Should the base layer be public? | Keep the base factories internal as the README says today, or export `baseBox`, `place`, `wires`, and `renderPlaced` with the checker and verifier behind them, which freezes an API this branch cannot maintain. |
| Is the visual target strict imitation of `images/` or the package's own style? | Move the default tables toward the measured reference, which retunes every golden, or keep the package table and let the style reference describe the gap, or treat imitation as a per-document palette decision. The two sources disagree, for example a node label at 29px measured against 34px in the package. |
| Should CI pay for a browser gate? | Keep `bun run browser:contract` a manual gate, or run it on every change and add a browser to CI, or spend that budget on verifier checks that need no browser. The verifier's browser-free recall is 8 of 8 on known defects (`.pstack/authoring-freedom/e3/recall.md`) and its cost per change is unmeasured. |
| Is the freeform node worth a permanent schema field? | Leave it out, which is this branch's reading of 0 uses in one run, or ship it default-off behind an addendum as prototype b did, or wait for a second author document that needs a box no constructor owns. |

## E1, two cold authors on the packed skill

Two fresh agents, each given the packed skill and one diagram brief. The dense subject was gemma-3-27b and the MoE subject was qwen3-30b-a3b, and both runs name the same author model, deepseek-v4-1-flash-1017, through the `magpie` local gateway, with upstream provider `mistral-vibe`, in the run manifests under `.pstack/authoring-freedom/diagrams/`.

The gemma run recorded 3 author rounds with the first clean at round 1, and its transcript counted 10 invocations with the first clean one at 2 (`.pstack/authoring-freedom/diagrams/gemma-3-27b/scorecard.json`). The qwen run recorded 7 author rounds, all clean, and its transcript counted 8 invocations (`.pstack/authoring-freedom/diagrams/qwen3-30b-a3b/scorecard.json`). Both graded 5 of 5 and 10 of 10 brief fact lines against `.pstack/authoring-freedom/e1-grades.md`, as recorded in `.pstack/authoring-freedom/e1-grades.md`. For a decision, the semantic API is authorable cold, so recorded rounds are a lower bound rather than the author's real cost.

The edit phase gave one well-formed two-line label change per run. The qwen edit survived its first render. The gemma edit produced one `connection.crossing` on the heads note (`.pstack/authoring-freedom/diagrams/gemma-3-27b/scorecard.json`), because the wider attention box does not move the right detail band or the left note lane. One of two is the honest count, and the sample is two runs with one edit each.

The 2026-12-03 Mistral record is spec `atlas-diagram/1`, so only `spec.unsupported` is measurable in it, at 1 (`.pstack/authoring-freedom/baseline/mistral-7b/scorecard.json`). Its round count, determinism, and edit verdict are unmeasured, and the old claim of zero diagnostics stays a self-report from the previous repository (`.pstack/authoring-freedom/baseline/summary.md`).

## E2, three rungs and what each cost

The ladder ran one fresh author per rung, all on the same subject and the same author model, so each row is one author and one document.

Rung a adds four optional semantic slots, and its author used one, `side.placement`, with no `detail.band` and no `note.lane` (`.pstack/authoring-freedom/e2/a/SKILL-ADDENDUM.md`). The run took 4 recorded author rounds with the first clean at 3, 33 transcript invocations, and 14 diagnostics, 9 crossing, 4 direction, and 1 missing field, with 0 geometry numbers (`.pstack/authoring-freedom/qwen/a/scorecard.json`). Nine of the 14 are `connection.crossing`, the failure the addendum warns about when a leader must cross a panel. The edit then produced 2 crossings. For a decision, the slots move the cost from coordinates to routing.

Rung b adds one off-by-default freeform node that takes a rectangle. The author never placed one, so the run shows 0 geometry numbers and 0 escape hatches, 6 author rounds with the first clean at 2, 27 diagnostics on the way, and an edit that survived (`.pstack/authoring-freedom/qwen/b/scorecard.json`). For a decision, a freedom nobody uses is not a freedom worth a schema field.

Rung c exports a base layer and asks the author to write a build script. The author wrote at least 266 coordinate literals, 89 x, 111 y, 33 width, and 33 height, and every recorded round exited 0 while the scorecard leaves re-derived diagnostics unmeasured for a script (`.pstack/authoring-freedom/qwen/c/scorecard.json`). The edit failed inside the author's own assertion at 443px against a 430px limit, before any package check ran (`.pstack/authoring-freedom/qwen/c/renders/edit/001.log`), and the scorecard reports determinism as unmeasurable for a script run. For a decision, the face buys nothing the semantic API lacks and it leaves the run unverifiable for determinism.

## E3, the verifier

`src/verify.ts` reconstructs a `PlacedDiagram` from the package's own HTML, reuses `checkPlaced`, and adds seven relationships that one artifact can prove. `llm-arch-diagram verify <html>` exits 0 with no finding, 1 with at least one, and 2 on a usage error. It adds six diagnostic codes and needs no new dependency. `bun run browser:contract` remains the pixel gate, because a static document parser cannot rasterise a glyph.

## Verifier recall and its labels

The sample is one rendered document built in the test, with 36 nodes and 29 wires. Eight tampers are string rewrites of it, the seven visual-review defects plus one DOM overlap. Measured recall is 8 of 8, the untouched sample reports 0, and both goldens report 0. The gate runs each tamper once and the verifier is deterministic, so there is no spread.

The labels matter as much as the number. `needs-browser` marks what a browser would measure and static HTML cannot, which covers the badge ink box, the full cascade and stacking context for paint order, and CSS colour forms other than six-digit hex. `undecidable` marks what the artifact does not carry, which covers the reference's lane intent for note bands, the title's large-text tier, whether emphasis inside a heading must be accent, port names and directions, and authored nesting for overlap. Recall is not precision, and no unseen defect was tested. The detail is in `.pstack/authoring-freedom/e3/recall.md`.

## The style reference and its provenance

`skills/draw-llm-architecture/references/style.md` is generated from the JSDoc on `src/author.ts` by `bun run skill:build`, so the reference and the source cannot drift. Every number carries one of three tags, `[measured html]`, `[measured image]`, or `[package]`. Two tests in `test/skill.test.ts` fail on a number with no source and on a number with no tag.

The measurement is `scripts/style-measurements.json`. It covers 132 corpus pages, with one page dropped, 34 html metrics, and 5 image metrics, each with a count, mode, quartiles, and range. `bun run style:measure` rewrites it from the corpus and `bun run style:check` reads the committed table, so the gate needs no corpus. The prose around the numbers is guidance and is not measured.

## What this branch does not claim

No claim here crosses a model or a provider. Every run in the branch used one author model through the `magpie` gateway, and the pstack role config reaches that gateway for several upstream providers, including `mistral-vibe`, `workbuddy`, `zhipu`, and OpenRouter. The runs did not use the other providers, so the rubric grades and the edit verdicts are the parent's own reading.

No claim here is a trend. There is one author per rung, one edit per run, and two E1 authors, and recorded rounds are a lower bound rather than a cost.

No claim here is about pixel fidelity. The verifier reports structure and relationships, and `bun run browser:contract` owns the pixels.

No claim here gives a maintenance cost. The base layer and the freeform field are prototypes outside the package, and nothing measured says what either costs to keep.
