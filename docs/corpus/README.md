# Corpus census

This directory treats the 132 reference diagrams as one design space. It answers three questions with data.

1. What structures do the references use?
2. Which of them can `llm-arch-diagram/2` express today?
3. When it renders one, how far is it from the ground truth?

The ground truth is `images/<slug>.webp`. The recreation under `reproduction/<slug>/workbuddy__*.html` is a second agent's reconstruction, so its own error is measured first and used as the tolerance band. The library output is the third artifact.

## Run

```sh
bun run corpus:census      # docs/corpus/census.json, .pstack/corpus-census/elements.json
bun run corpus:noise       # docs/corpus/noise-floor.json, .pstack/corpus-noise-floor/
bun run corpus:documents   # docs/corpus/documents/, .pstack/corpus-census/html/
bun run corpus:coverage    # docs/corpus/coverage.json, docs/corpus/coverage.md
bun run corpus:ledger:check # validates the committed ledger's shape and budget
bun run corpus:parity      # docs/corpus/parity.json, docs/corpus/parity.md
```

`corpus:noise` renders all 132 reference HTML files at their `repro-canvas` size in ego-browser and writes one screenshot per slug. It takes several minutes. `corpus:parity` reads the artifacts of `bun run visual:parity -- --current-dir .pstack/corpus-census/html --samples <slugs>` and takes about six minutes for the 19 representatives.

The corpus is not in this repository. Point `LLM_ARCH_CORPUS` or `--corpus` at `../llm-arch-reproduction`.

## Noise floor

`SSIM` here is `1 - normalized distortion` from `magick compare -metric SSIM`, so higher is better. Both images are compared at the reference canvas size. The WebP is a uniform scale of that canvas, so the resize does not change its aspect.

| Statistic | Reference HTML vs WebP |
| --- | ---: |
| min | 0.6951 |
| p25 | 0.7680 |
| median | 0.7865 |
| p75 | 0.8137 |
| max | 0.8822 |

The reconstruction itself is 12 to 31 SSIM points below the image. Any library parity claim below the 0.7865 median is inside the reconstruction's own error and cannot be read as a content difference.

## Feature matrix and representatives

`docs/corpus/census.json` holds one row per slug with the canvas size, DOM and panel depth, repeat decoration, residual count, side inputs, detail bodies, MoE badges, note lanes, branch counts, paint fills, plus and multiply ownership, and the measured style values. `style.requested` records support for the requested border 4, radii 26 and 22, font sizes 110, 42, 36, and 30, colours `#f27200`, `#5e5e5e`, and `#d5d5d5`, plus 52, and multiply 36.

Measured support across 132 references.

| Value | References with it |
| --- | ---: |
| border 4 | 69 |
| radius 26 | 20 |
| radius 22 | 34 |
| font 110 | 5 |
| font 42 | 38 |
| font 36 | 70 |
| font 30 | 89 |
| `#f27200` | 9 |
| `#5e5e5e` | 118 |
| `#d5d5d5` | 129 |
| plus height 52 | 7 |
| multiply height 36 | 13 |

The requested radius and operator sizes are minority values. The dominant radius in the corpus is 18 and the dominant node font is 30.

Greedy set cover over the feature keys selects 19 representatives. The holdout set is `kimi-k3`, `laguna-s-2-1`, `qwen3-6-35b-a3b`, `tencent-hy4-770b-a49b`, `xlstm-7b`, and the replacement `glm-5-2`. `xlstm-7b` is contaminated: the note and repeat prototype used it as fork D evidence before it became a holdout. It is reported but does not count toward the five clean holdouts. A later audit found the holdout set changed four times during selection, so the reservation is not as clean as the first report said.

## Coverage

All 132 slugs have a semantic document under `documents/`. Every one parses, checks, renders, and verifies with zero diagnostics and zero `verifyHtml` codes.

That proves validity, not fidelity. Each document is derived mechanically from the reference geometry and labels, then `scripts/corpus-coverage.ts` re-derives its feature set and compares it with the census row. 31 of 132 match every compared feature.

| Feature | Rows that differ |
| --- | ---: |
| detail bodies | 48 |
| multiply | 73 |
| notes | 35 |
| MoE presence | 21 |
| MoE routed badge | 7 |
| MoE shared badge | 4 |
| residuals | 6 |
| plus | 6 |
| side input | 3 |

The 48 detail-body rows have two causes. 32 rows name a body outside `swiglu | moe`, which is the vocabulary gap. 23 rows lose a supported body because the translator drops a composite when no anchor keeps the document clean. Seven rows have both. The 16 dropped-only rows are a translator ceiling, not a library verdict, so the 48 overstates the body gap. The multiply count follows the missing SwiGLU bodies. MoE and note differences mix a real vocabulary gap with the translator's heuristic limit; `docs/corpus/coverage.md` lists them per slug.

Read the coverage as two numbers. 132 of 132 are structurally valid. 31 of 132 are feature-faithful. The second number is the one a reproduction claim needs. Each imperfect row carries a coverage code: `coverage.detail-body-closed`, `coverage.detail-body-dropped`, `coverage.repeat-decoration`, `coverage.flow-grouping`, `coverage.placement-lane`, `coverage.moe`, or `coverage.moe-arity`. These are report codes, not `checkDiagram` codes, because a feature the translator dropped never reaches the checker.

## Capability ledger

`docs/corpus/ledger.json` and `docs/corpus/ledger.md` judge all 132 rows against the current model. A gap is recorded only when the row can name the census key, the reference file, and the library symbol that fails. The ledger is a committed analysis, not a generated artifact. `bun run corpus:ledger:check` validates its row count, verdict totals, proposal budget, and cited references.

| Verdict | Rows |
| --- | ---: |
| expressible | 57 |
| syntax gap | 74 |
| layout gap | 1 |
| authoring ergonomics gap | 0 |

Gap families with at least three requesting slugs.

| Gap | Slugs | Proposal | Kind |
| --- | ---: | --- | --- |
| side.multiple | 31 | P5 side list | operation field |
| body.attention | 29 | P1 lanes body | detail body |
| paint.fill | 16 | P8 role fills | palette field |
| body.linear-attention | 11 | P1 lanes body | detail body |
| panel.dash | 9 | P6 group panel | stack field |
| body.hyper | 9 | P3 streams body | detail body |
| body.mamba | 8 | P2 sequence body | detail body |
| column.second | 8 | P7 second column | node kind |
| moe.arity | 4 | P4 expert list | body field |
| note.beside | 4 | P9 beside note | note position |
| panel.title | 3 | P6 group panel | stack field |

`detail.band-left` and `side.sum` request one slug each and stay excluded by the three-slug budget.

## Prototypes

Two throwaway harnesses compare the API forks on diagnostics, `verifyHtml` codes, and authored cost. Both are under `.pstack/api-forks/` and neither ships.

| Fork | Variants | Result |
| --- | --- | --- |
| residual owns the plus | derived, first-class plus, sibling plus | keep derived. First-class costs 236 to 323 bytes and 2 to 3 nodes per document, and no reference anchors a plus. |
| detail body | closed union, free flow body, open union | open union `swiglu | moe | flow`. It renders 5 of 5 evidence documents, 2 of 5 carry one `relation.band` verify finding, the common composites stay byte-identical, and it covers 48 coverage rows. The prototype measured five documents, not 132. |
| note placement | position plus align, lane, port | keep the hybrid. Lane rejects 4 of 4 evidence documents with 5 `connection.crossing` findings. Port rejects 1 of 4. |
| repeat decoration | coupled times, separate brace and label | separate. Coupled silently misplaced 3 of 4 census patterns and rejected a count of 1. Separate is clean on 8 of 8 for about 9 extra tokens per repeat. |

The repeat change landed. The open union is the measured recommendation for the vocabulary decision and is not landed.

## Parity

19 representatives, device pixel ratio 1, reference canvas size, SSIM against the WebP ground truth.

| Statistic | Value |
| --- | ---: |
| samples | 19 |
| pass at epsilon 0 | 0 |
| best delta | -0.0271 |
| median delta | -0.0517 |
| worst delta | -0.1039 |
| epsilon needed for 19 of 19 | 0.1039 |

The library is 2.7 to 10.4 SSIM points below the reference reconstruction. An epsilon of 0.104 would make every representative pass. Whether that band is acceptable is a product decision.

The 19 documents come from the mechanical translator, so part of the gap is content it dropped. The two curated examples show the rest. `llama-3-8b` scores -0.0721 and `deepseek-v3` scores -0.0639 against the same floor. Both are worse than the representative median. The three representatives that match every compared feature score -0.0381, -0.0482, and -0.0727. Dropping detail panels can raise SSIM, so a content-faithful document is not automatically a closer render. Layout and style carry most of the deficit.

`component:parity` covers only the two slugs with component targets, `llama-3-8b` and `deepseek-v3`. It matched 24 of 25 and 36 of 37 targets. The missing target is `repeat-brace`, whose reference landmark needs an accepted brace measurement that only some slugs have.

## Holdout

A fresh agent read only the README, the shipped skill, the five images, and the source types. It never opened the recreations or the tuned documents.

| Slug | Diagnostics | verifyHtml | Features that differ |
| --- | ---: | ---: | --- |
| glm-5-2 | 0 | 0 | residuals, side, multiply, plus |
| kimi-k3 | 0 | 0 | detail body |
| laguna-s-2-1 | 0 | 0 | residuals, plus, multiply |
| qwen3-6-35b-a3b | 0 | 0 | detail body, multiply |
| tencent-hy4-770b-a49b | 0 | 0 | residuals, side, detail body, multiply, plus |
| xlstm-7b, contaminated | 0 | 0 | all |

Five clean holdouts are valid. None is feature-exact. xlstm-7b is feature-exact but was a fork D tuning document, so it does not count toward the clean five. Every clean mismatch carries a coverage code in the holdout notes, and the detail-body gap appears in kimi-k3, qwen3-6-35b-a3b, and tencent-hy4-770b-a49b. The residual and side differences in glm-5-2 and laguna-s-2-1 are named by the blocking symbol in `docs/corpus/holdout/glm-5-2-notes.md` and `docs/corpus/holdout/NOTES.md`.

Isolation is self-reported. The author ran from a written instruction not to open the recreations, and the tab was removed after its result, so the restriction cannot be audited from a delegate transcript.

## Providers and review

`magpie` is the operator's local gateway, not a provider. Resolve the provider from the first segment of a model id. This run's role config reaches `mistral-vibe`, `workbuddy`, `zhipu`, and OpenRouter through that gateway. The holdout author used model deepseek-v4-1-flash-1017 from provider mistral-vibe.

The first handoff said every role model used provider `magpie` and that no other provider was available. That named the gateway and was wrong. A trail audit by model glm-5.4 from provider zhipu ran after the correction. It found 12 flags, including the SSIM conversion error, a contaminated holdout, parity attribution that mixed translator loss with layout loss, and an audit row that overclaimed. The numbers below are the corrected ones. The full review is `docs/pstack/corpus-census/trail-review.md`.

## Authoring cost

The repeat prototype measured the only landed before and after. Coupled to separate costs 120 to 144 bytes and 9 tokens per document, with no change in authored node count.

The six holdout documents cost 394 to 670 whitespace tokens each, mean 545, and 3,260 to 7,368 bytes. Token here means a whitespace-split word of pretty JSON, not a model token. Bytes and tokens therefore carry the same information. The five original documents span 26 minutes, about 5 minutes each; `glm-5-2` was authored in a later run. The times are inferred from file stamps, not instrumented.

`bun scripts/authoring-scorecard.ts docs/corpus/holdout-run --summary` reads five of the holdout documents in a reconstructed recorder layout. It reports 5 rounds, first clean round 1, 0 diagnostics, 0 geometry numbers, 0 escape hatches, and deterministic rerender. The run was reconstructed after the fact, so it is not a live authoring transcript.

## Decisions for the operator

1. Pixel fidelity. The library sits 2.7 to 10.4 SSIM points below the reference recreation. Accept an epsilon near 0.10, or spend the next change on layout parity.
2. Public vocabulary. The measured recommendation is to add `flow` as a third detail body and keep the composites. The ledger instead proposes three constrained bodies. The decision fixes which one the coverage report measures.
3. Component budget. The smallest proposal set is one body kind plus the `multiply` node. The full ledger set is nine proposals. Both are in `docs/corpus/ledger.md`.
4. CI. A full coverage run needs the external corpus and about 10 minutes. A gate could run the census and the 31 feature-exact rows, or only the five holdouts.
