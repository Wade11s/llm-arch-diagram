# ADR 0004: authoring freedom

Status: proposed. Scope: the diagnostics the verifier adds and the evidence under `.pstack/authoring-freedom/`. It proposes no change to the document model, and it reopens neither ADR 0003 nor ADR 0001 section 3. The contract it measures is the [README](../../README.md), and this ADR does not restate it.

## Context

The operator asked one question. How much placement freedom should an agent get before the package stops being a semantic authoring API and becomes a drawing tool with a renderer? The package currently answers by removing freedom. An author names operations, details, and notes and the package owns every coordinate. The branch was asked whether that removal is too tight, and it answered with measurement instead of opinion.

Two constraints were settled before the branch started and are not reopened here.

- ADR 0003 settled that the agent writes semantics. Document values name a model and its parts, and the package writes HTML and SVG. No attribute, path, or class name crosses the authoring boundary.
- ADR 0001 section 3 settled that positions are never snapped to a global grid. L4 and L5 lost pixel fidelity for no vocabulary gain, and moving every box is the option that ADR closed.

So the freedom under test is semantic freedom, not coordinate freedom, and the one coordinate prototype the branch did try is measured as a cost.

## What was built

### The instrument

`scripts/authoring-recorder.mjs` records one round per invocation into a run directory, and `scripts/authoring-scorecard.ts` re-derives every diagnostic through the package API. A recorder log that disagrees with the re-derived result is reported, not trusted. `test/scorecard.test.ts` holds ten tests over the re-derivation, the escape-hatch rule, and the edit verdict. The run-directory shape and the flags are in the README section "Authoring scorecard".

Rerun: `bun scripts/authoring-scorecard.ts .pstack/authoring-freedom/qwen/a --summary` and `bun test test/scorecard.test.ts`.

### E1, two cold authoring runs

Two fresh agents, each given the packed skill and one diagram brief, one dense subject and one MoE subject. The 2026-12-03 Mistral 7B record was re-scored as well, and because its spec is `atlas-diagram/1`, only `spec.unsupported` is measurable in it.

Rerun: `bun scripts/authoring-scorecard.ts .pstack/authoring-freedom/diagrams/gemma-3-27b .pstack/authoring-freedom/diagrams/qwen3-30b-a3b --summary`.

### E2, three throwaway prototypes

Three copies of the package, each packed and installed for a fresh agent on the same subject and the same author model. Prototype a adds four optional semantic slots (`detail.side`, `detail.band`, `note.lane`, `side.placement`). Prototype b adds one `freeform` node that takes a rectangle and is off by default. Prototype c exports a base layer plus `place`, `wires`, and `renderPlaced`, so the author submits a build script. Each prototype ships `references/freedom.md` as its addendum.

Rerun: prototype a needs `--api` against its own copy, and the exact command is in `.pstack/authoring-freedom/e2/a/SCORECARD.md`. B and c run under the shared scorecard.

### E3, the verifier

`src/verify.ts` exports `verifyHtml`, which reconstructs a `PlacedDiagram` from the package's own HTML and reuses `checkPlaced` plus seven relationships a single artifact can prove. The CLI exposes it as `llm-arch-diagram verify <html>`. It adds six diagnostic codes, ships eight tamper fixtures in `test/verify.test.ts`, and needs no new dependency.

Rerun: `bun run cli verify examples/out/llama-3-8b.html` exits 0, and `bun test test/verify.test.ts` fails if any tamper stops being caught.

### The style reference

`skills/draw-llm-architecture/references/style.md` is generated from the JSDoc on `src/author.ts` by `bun run skill:build`. Every number carries one of three tags, `[measured html]`, `[measured image]`, or `[package]`, and two tests in `test/skill.test.ts` fail on an unsourced number and on a number without a tag. The measurement itself is `scripts/style-measurements.json`, which `bun run style:measure` rewrites from the corpus and `bun run style:check` reads without one.

Rerun: `bun run style:check` and `bun test test/skill.test.ts`.

## Settled by experiment

Every number below is in the named file. Where the sample is one, the claim says so.

| claim | observed number | what would overturn it |
| --- | --- | --- |
| The recorder undercounts a cold author who also checks through the library, so a recorded round count is a lower bound. | The gemma run records 3 author rounds with the first clean at round 1, while its transcript counts 10 invocations and the first clean invocation is 2. The qwen run records 7 author rounds and 8 invocations, first clean at 1 in both. `rounds.logMismatches` is 0 in the four document runs and unmeasured in the script run. Sources: `.pstack/authoring-freedom/diagrams/gemma-3-27b/scorecard.json`, `.pstack/authoring-freedom/diagrams/qwen3-30b-a3b/scorecard.json`, `scripts/authoring-scorecard.ts` | A run whose log and re-derived diagnostics disagree, or a run where the transcript counts fewer invocations than the recorder recorded. |
| On the packed skill, two cold authors each reached a clean document with no authored geometry and no escape hatch, and both documents re-render to identical bytes. | 2 of 2 runs at 0 diagnostics, 0 geometry numbers, 0 escape hatches, 9 of 9 brief fact lines each, rubric 5 of 5 each, `rerenderIdentical` true twice. Sources: `.pstack/authoring-freedom/diagrams/gemma-3-27b/scorecard.json`, `.pstack/authoring-freedom/diagrams/qwen3-30b-a3b/scorecard.json`, `.pstack/authoring-freedom/e1-grades.md` | An E1 artifact that drops a brief fact, carries any geometry key, or renders differently on the second pass. |
| The current API keeps a single well-formed label edit intact in 1 of 2 documents. | qwen survived on the first edit render; gemma did not, with one `connection.crossing` on the heads note. One edit per run, two runs. Sources: `.pstack/authoring-freedom/diagrams/qwen3-30b-a3b/scorecard.json`, `.pstack/authoring-freedom/diagrams/gemma-3-27b/scorecard.json`, `.pstack/authoring-freedom/diagrams/gemma-3-27b/renders/edit/001.log` | Repeating the same edit on either document with the opposite verdict. A note lane or detail band that follows a wider box would overturn the gemma half. |
| The four semantic slots move the cost from coordinates to wire routing. | 14 diagnostics (9 `connection.crossing`, 4 `connection.direction`, 1 `field.missing`), 33 transcript invocations, first clean at 5, 4 recorded author rounds with the first clean at 3, 0 geometry numbers. The one author used `side.placement` only, not `band` or `lane`, which the final document shows. Sources: `.pstack/authoring-freedom/qwen/a/scorecard.json`, `.pstack/authoring-freedom/qwen/a/renders/author/004.json` | One author using `detail.band` or `note.lane`, or a run that reaches zero diagnostics in fewer rounds than the baseline's one. |
| The default-off freeform node was not used by the one author who had it. | 0 geometry numbers, 0 escape hatches, 6 author rounds with the first clean at 2, 15 invocations, 27 diagnostics on the way (20 `connection.crossing`, 3 `layout.overlap`, 2 `layout.outside-canvas`, 2 `connection.direction`), edit survived. Source: `.pstack/authoring-freedom/qwen/b/scorecard.json` | One document that places a freeform box, or an escape-hatch count above 0 under that prototype's API. |
| The public base layer costs at least 266 authored coordinate literals for a diagram the semantic API places with none. | 266 literal x, y, width, and height values (89, 111, 33, 33), 3 recorded author rounds with the first clean at 1, an unmeasured diagnostics count that the recorder exit reports as 0 on every round, no determinism reading, and an edit that failed inside the author's own fit assertion at 443px against a 430px limit before any package check ran. Sources: `.pstack/authoring-freedom/qwen/c/scorecard.json`, `.pstack/authoring-freedom/qwen/c/renders/edit/001.log` | A script run with a lower count under the same counter, or an edit that reaches the package's own checks instead of the author's assertion. |
| The static verifier caught every known visual-review defect in its sample. | 8 of 8 tampers on one 36-node, 29-wire document, 8 fixtures, 0 findings on both goldens and on the untouched sample. Sources: `.pstack/authoring-freedom/e3/recall.md`, `test/verify.test.ts`, `src/verify.ts` | A tamper in that set that a later `src/verify.ts` misses. The number is recall on eight known defects, not precision and not unseen defects. |
| Every number in the style reference resolves to a labelled source, and the prose names the statistic it came from. | 34 html metrics and 5 image metrics over 132 corpus pages, one page dropped by the title check, three tags in use, 48 numbers in the prose, and 0 of them unsourced under an independent recount. `bun run style:check` fails on a number that resolves to neither the table nor the default metrics. Sources: `scripts/style-measurements.json`, `test/skill.test.ts` | A committed number in `style.md` with no tag, or a word like "typical" attached to a quartile. |

## Left to the operator

| question | why no experiment answers it | the options as they actually differ |
| --- | --- | --- |
| How wide should the default freedom be? | The ladder ran one author per rung on one author model, so it gives the cost of one rung and cannot say what a wider set of authors wants. No artifact records reuse or preference. | Keep the semantic API as the only default and publish the slots and the base layer as opt-in addenda, or widen the default schema with the four slots (14 diagnostics and 33 invocations for one author in `.pstack/authoring-freedom/qwen/a`), or ship nothing wider and close the question as answered by the baseline. |
| Should the base layer be public? | The prototype gives the cost of the face at 266 numbers and says nothing about whether a caller wants it. Nothing measured survives a version bump. | Keep the base factories internal and unshipped, as the README says today, or export `baseBox`, `place`, `wires`, and `renderPlaced` with the checker and verifier behind them, which freezes an API this branch cannot maintain. |
| Is the visual target strict imitation of `images/` or the package's own style? | `style.md` measures both and they disagree, for example a node label at 29px measured against 34px in the package and a main gap of 45px against 60px. No run scored a render against a reference image. | Move the default tables toward the measured reference, which retunes every golden, or keep the package table and let `style.md` describe the gap, or treat imitation as a per-document palette decision. |
| Should CI pay for a browser gate? | The verifier catches 8 of 8 known defects without a browser, and several of its checks are narrowed as `needs-browser` or `undecidable`. The cost of `bun run browser:contract` on every change is unmeasured. | Keep `bun run browser:contract` a manual gate, or run it on every change and add a browser to CI, or spend that budget on verifier checks that need no browser. |
| Should an unknown document key be a diagnostic instead of a silent drop? | A parsed document with a dropped `style` key currently renders with 0 findings, so no run here could measure the cost of rejecting it. The strictness is a product position, not a measurement: a warning catches the mistake, and a rejection makes every typo fatal. | Reject the key with `field.invalid`, which changes the diagnostic set and forces every caller to keep documents exact, or keep the silent drop and rely on the verifier plus the scorecard's escape-hatch count, or add the key to the schema so it is placed somewhere instead of dropped. |
| Is the freeform node worth a permanent schema field? | The sample is one author and that author placed 0 boxes, so the measurement cannot distinguish an unwanted field from an unnecessary one. | Leave it out, which is this branch's reading of 0 uses, or ship it default-off behind an addendum as prototype b did, or wait for a second author document that needs a box no constructor owns. |

## Rejected

- A diagnostic for an unknown document key. `parseDiagram` still accepts and drops `style` or `html` with no finding, so an author who tries an escape hatch gets silence (`.pstack/authoring-freedom/decisions.tsv`). Closing it changes the diagnostic set the README pins, so the branch records the gap and leaves the strictness call to the operator.

- The freeform node as a schema change. One author had the freedom and placed 0 boxes, with 0 geometry numbers and 0 escape hatches (`.pstack/authoring-freedom/qwen/b/scorecard.json`). The branch does not recommend it.
- The base layer as the default face. 266 authored numbers against 0 for the semantic version, and an edit that died at 443px in a 430px box inside the author's own assertion (`.pstack/authoring-freedom/qwen/c/renders/edit/001.log`).
- A hardcoded escape-hatch key list in the scorecard. It scored prototype a's own semantic fields as 4 escapes where the derived rule scores 1, so the rule became what the `--api` module drops or rejects (`scripts/authoring-scorecard.ts`, `.pstack/authoring-freedom/decisions.tsv`).
- The first pair of edit rounds. The dictated label had no `br()` and measured one 40-plus character line, giving 18 findings on qwen and 5 on gemma. Both attempts are kept under `.pstack/authoring-freedom/diagrams/gemma-3-27b/renders/edit-attempt1-oneline` and were replaced, because they measured the label, not the API.
- A parser warning for silently dropped keys. `parseDiagram` still accepts and drops `style` and `html` with 0 diagnostics (`.pstack/authoring-freedom/decisions.tsv`), which is a real gap in the feedback loop, and adding a code would change the diagnostic set the README pins.

## Verification

Run at this branch head for this document.

- `bun run docs:check` exits 0.
- `bun run typecheck` exits 0.
- A dash scan over this file and the memo prints 0, so neither carries an em dash or an en dash.
- The gate output this section reports is captured in `.pstack/authoring-freedom/gates.log`.

Run at the branch head before this document was written, reported by the parent.

- `bun run check` exits 0, all nine gates.
- `bun run consumer:check` exits 0.

What remains unverified.

- No independent judge scored these runs. Every model in `.pi/pstack-models.json` is provider `magpie`, the parent's provider, so the rubric grades and the edit verdicts are the parent's own reading (`.pstack/authoring-freedom/e1-rubric.md`).
- The sample is one author per rung, one edit per run, and one author model for all five runs. No claim here crosses a model or a provider.
- Verifier precision and unseen defects are unmeasured (`.pstack/authoring-freedom/e3/recall.md`). Several of its checks are narrowed to `needs-browser` or `undecidable`.
- The style reference's numbers are measured. Its prose is not.
- Recorded rounds are a lower bound, so any round count here is the recorder's lower bound, not the author's true cost. The gap is direct library checks that never reached the recorder: seven of the ten gemma invocations bypassed it.

## Erratum, model providers

`magpie` is a local gateway, not a provider. The model ids in `.pi/pstack-models.json` resolve to upstream providers: `mistral-vibe`, `workbuddy`, `zhipu`, and OpenRouter. The sentence above that calls every model provider `magpie` names the gateway and is wrong. The scored runs still used one author model, but the config did contain other providers, so the missing cross-provider review is a choice, not a limitation.
