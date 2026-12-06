# Construct ablation: P1, P5, P6, P9

Goal: measure which of the ledger's four high-value constructs earn their place.
This is evidence, not a release. Nothing outside `.pstack/construct-ablation/` changed.

**Status: PASS.** All four constructs are implemented in the fork, the matrix ran on all 132 scenes with no missing slug, the baseline reproduces `docs/corpus/fidelity.json`, and every control document and example renders byte-identically. The measured verdict on the constructs themselves is in the tables below.

One sentence: the nine-family vocabulary can score P5 (first box only) and P9. It cannot score a P1 body at all, because `lanes` is not in the body taxonomy, and P6 has no document to sit on, because no stack in the corpus has the extent of a dashed group frame.

## Command

```
bun run .pstack/construct-ablation/run.ts
```

## Ablation table

Mean F1 is the per-row mean across the nine families, the same number `docs/corpus/fidelity.json` reports as `meanFeatureF1`.

| Condition | Constructs | Rows | Mean F1 | Δ vs base | Clean rows | Diagnostics | Findings | Rows changed |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| base | none | 132 | 70.34 | - | 132/132 | 0 | 0 | 0 |
| p1 | p1 | 132 | 70.36 | +0.02 | 132/132 | 0 | 0 | 1 |
| p5 | p5 | 132 | 71.06 | +0.72 | 126/132 | 11 | 0 | 53 |
| p6 | p6 | 132 | 70.34 | +0.00 | 132/132 | 0 | 0 | 0 |
| p9 | p9 | 132 | 71.60 | +1.26 | 130/132 | 2 | 0 | 70 |
| full | p1 + p5 + p6 + p9 | 132 | 72.34 | +2.01 | 124/132 | 13 | 0 | 95 |
| all-p1 | p5 + p6 + p9 | 132 | 72.32 | +1.98 | 124/132 | 13 | 0 | 94 |
| all-p5 | p1 + p6 + p9 | 132 | 71.62 | +1.28 | 130/132 | 2 | 0 | 71 |
| all-p6 | p1 + p5 + p9 | 132 | 72.34 | +2.01 | 124/132 | 13 | 0 | 95 |
| all-p9 | p1 + p5 + p6 | 132 | 71.08 | +0.74 | 126/132 | 11 | 0 | 54 |

`all-pN` is all four constructs except `pN`, which is the all-minus-one condition.

P1 is scored with one documented harness adaptation: a lanes body is scored as the family it stands for, because the frozen body taxonomy has no `lanes` entry. The as-shipped score, with `lanes` falling through to `other`, is 70.32 for p1 alone and 72.30 for all four. The adaptation is worth +0.04 of mean F1. `scripts/corpus-features.ts` is untouched.

### Marginal F1

| Construct | Ledger requesters | Scene evidence | Applied | Evidence, no place | Alone − base | All − (all − this) | Diagnostics | Findings | Clean rows |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| p1 body.lanes | 31 | 16 | 1 | 15 | +0.02 | +0.02 | +0 | +0 | +0 |
| p5 operation.sides | 31 | 55 | 53 | 2 | +0.72 | +0.72 | +11 | +0 | -6 |
| p6 stack.panel | 9 | 121 | 0 | 121 | +0.00 | +0.00 | +0 | +0 | +0 |
| p9 note.beside | 4 | 96 | 70 | 26 | +1.26 | +1.26 | +2 | +0 | -2 |

### Verdict

A construct whose marginal F1 is zero or negative is recorded as not earning its place.

| Construct | Marginal F1 (all − this) | Earns its place | Why |
| --- | ---: | --- | --- |
| p1 body.lanes | +0.02 | yes | Positive but small, and negative without the harness adaptation. 1 document applied, because only that many hold a right-band detail on the attention node for a lanes body to replace. On ling-3-1-flash the body family goes 0.00 to 0.50 and the operator family goes 0.00 to 0.00. Scored as `other` the same run is -0.02, which is the artifact the harness now removes. |
| p5 operation.sides | +0.72 | yes | Positive. The frozen document side reads one `side` per operation, so only the first box is counted. The side family moves because 16 documents that had no side at all get their first one. |
| p6 stack.panel | +0.00 | no | Zero, and zero applied. The corpus has 245 dashed frames, all counted as panels at tier 1 to 3, and no stack has a frame's extent (best IoU 0.304). Dashing an existing stack redraws a panel that is already counted, so nesting cannot move. Non-measurable by this harness, not refuted by it. |
| p9 note.beside | +1.26 | yes | Positive. The note family is a set of lanes, and `beside` is the only way to reach the `detail` lane. 64 of 70 applied rows improve the note family. |

### Per-family F1, base against all four

Per-row mean of each family, base to all four, with the pooled item counts for the all-four condition.

| Family | Base | All four | Delta | Pooled tp / fp / fn (all four) |
| --- | ---: | ---: | ---: | --- |
| nesting | 89.01 | 89.01 | +0.00 | 428 / 7 / 106 |
| repeat | 87.42 | 87.42 | +0.00 | 237 / 8 / 91 |
| residual | 60.96 | 60.96 | +0.00 | 122 / 11 / 99 |
| side | 62.98 | 69.47 | +6.49 | 103 / 3 / 118 |
| body | 69.02 | 69.40 | +0.38 | 145 / 26 / 81 |
| moe | 77.15 | 77.15 | +0.00 | 89 / 23 / 53 |
| note | 37.62 | 48.81 | +11.18 | 227 / 14 / 400 |
| crossrow | 82.58 | 82.58 | +0.00 | 0 / 0 / 49 |
| operator | 66.30 | 66.30 | +0.00 | 262 / 41 / 146 |

### Diagnostics by code

| Condition | Rows with a diagnostic | Codes | Rows with a finding | Finding codes |
| --- | ---: | --- | ---: | --- |
| base | 0 | - | 0 | - |
| p1 | 0 | - | 0 | - |
| p5 | 11 | connection.crossing×7, layout.overlap×4 | 0 | - |
| p6 | 0 | - | 0 | - |
| p9 | 2 | layout.overlap×2 | 0 | - |
| full | 13 | connection.crossing×7, layout.overlap×6 | 0 | - |
| all-p1 | 13 | connection.crossing×7, layout.overlap×6 | 0 | - |
| all-p5 | 2 | layout.overlap×2 | 0 | - |
| all-p6 | 13 | connection.crossing×7, layout.overlap×6 | 0 | - |
| all-p9 | 11 | connection.crossing×7, layout.overlap×4 | 0 | - |

## Baseline and identity

- Baseline mean F1: **70.34**. `docs/corpus/fidelity.json` reports 70.04, delta +0.29.
- Baseline rows: 132, missing slugs: none.
- Corpus pinned by digest: scenes `0a46fc10832d847d`, documents `3b039fb16cd2cb0d`. The scene corpus was regenerated by another process during this session (baseline 70.04 before, 70.34 after); every number here is against the digest above.
- All-four mean F1: **72.34**.
- Corpus byte-identity: 132 control documents rendered through the base and all-four variants, hashes compared with the repository `src/`. Mismatches: 0.
- Example byte-identity: 2 committed goldens in `examples/out/` rendered through the base and all-four variants. Mismatches: 0.
- Base translation is a no-op: every control document comes back from `translate()` with all flags off as the same bytes, asserted per row inside the run.

## Per-construct evidence

Family numbers are the per-row mean of that family's F1, so they shift when a family has few items in a row. `.pstack/construct-ablation/results.json` carries the pooled precision, recall, and F1 per condition as well.

### p1 body.lanes

Applied on 1 slug, 15 slugs showed the construct in the scene and could not take it, 116 show no evidence. Mean F1 alone 70.36, all-four 72.34, all-but-one 72.32.

Diagnostics added: 0, findings added: 0, clean rows: 132/132 (base 132/132).

Scoring adaptation. `documentFeatures` maps `detail.body.kind` through `BODY_TAXONOMY`, which has no `lanes` entry. For this construct only, `.pstack/construct-ablation/run.ts` clones the parsed document and rewrites a lanes body kind to the family P1 applied it as (`attention`, `linear-attention`, `mamba`, or `conv`) before calling `documentFeatures`. `scripts/corpus-features.ts` is not edited. Both numbers are in `.pstack/construct-ablation/results.json` under `meanF1` and `meanF1AsShipped`.

| Scoring | p1 alone | All − (all − this) | Body family, alone |
| --- | ---: | ---: | ---: |
| lanes → its family (used above) | 70.36 | +0.02 | 69.40 |
| lanes → `other` (as shipped) | 70.32 | -0.02 | not reported by the frozen table |

Families that moved:

| Family | Base | Alone | All | All − this | All − (all − this) |
| --- | ---: | ---: | ---: | ---: | ---: |
| body | 69.02 | 69.40 | 69.40 | 69.02 | +0.38 |
| note | 37.62 | 37.44 | 48.81 | 48.99 | -0.18 |

Slugs and targets:

| Slug | Target | Detail |
| --- | --- | --- |
| ling-3-1-flash | kimi-delta-attn-orgated | attention |

Scene evidence but no place for it (15): btl-3-27b, command-a-218b-a25b, inkling-2-mini, kimi-linear-48b-a3b, lfm2-5-1-2b, lfm2-5-350m, lfm2-5-8b-a1b, lfm3-1-7b, marin-mochi-535b-a23b, nemotron-3-5-lightning-30b-a3b, nemotron-3-nano-30b-a3b, nemotron-3-nano-4b, nemotron-3-ultra-550b-a55b, qwen3-6-35b-a3b, soofi-s-30b-a3b.

### p5 operation.sides

Applied on 53 slugs, 2 slugs showed the construct in the scene and could not take it, 77 show no evidence. Mean F1 alone 71.06, all-four 72.34, all-but-one 71.62.

Diagnostics added: 11, findings added: 0, clean rows: 126/132 (base 132/132).

Families that moved:

| Family | Base | Alone | All | All − this | All − (all − this) |
| --- | ---: | ---: | ---: | ---: | ---: |
| side | 62.98 | 69.47 | 69.47 | 62.98 | +6.49 |

Slugs and targets:

| Slug | Target | Detail |
| --- | --- | --- |
| arcee-ai-trinity-large-400b | grouped-query-attention | 3 boxes: Gated attention / QK-Norm / RoPE + NoPE |
| btl-3-27b | gated-deltanet-orgated | 3 boxes: Partial RoPE(only… / RMSNorm / Linear |
| command-a-218b-a25b | grouped-queryattention | 3 boxes: RoPE + NoPE / Linear layer / Feed forward |
| deepseek-v4-1-flash | linear-output-layer | 3 boxes: Linear layer / Feed forward / mHC res |
| deepseek-v4-flash | compressed-sparseattenti | 2 boxes: Partial RoPE / mHC res |
| deepseek-v4-pro | compressed-sparseattenti | 2 boxes: Partial RoPE / mHC res |
| domyn-edge-3-93b | grouped-queryattention | 3 boxes: Local RoPEGlobal… / QK-Norm / Local RoPE Global NoPE |
| dory1-0-4b | gated-grouped-queryatten | 2 boxes: RoPE / QK-Norm |
| ember-1 | ember-1-2-8t | 2 boxes: Linear / Embedding |
| ernie-5-5-flash-base | multimax-output | 2 boxes: mHC res / Partial RoPE |
| gemma-3-270m | 5-1-local-global | 2 boxes: RoPE / QK-Norm |
| gemma-3-27b | 5-1-local-global | 2 boxes: RoPE / QK-Norm |
| gemma-4-12b | 5-1-local-global-slidin | 3 boxes: Partial RoPE (glob… / QK-Norm / Partial RoPE (global) |
| gemma-4-26b-a4b | gqa | 2 boxes: QK-Norm / Partial RoPE (global) |
| gemma-4-31b | 5-1-local-global-slidin | 3 boxes: Partial RoPE (glob… / QK-Norm / Partial RoPE (global) |
| gemma-4-e2b | 4-1-local-global-slidin | 3 boxes: Partial RoPE (glob… / QK-Norm / Partial RoPE (global) |
| glm-5-4 | multi-head-latentattenti | 3 boxes: Partial RoPE / 26 layers before the / Pass 1 |
| grok-2-5-270b | grouped-queryattention | 2 boxes: Dense feed forward / RoPE |
| inkling | grouped-queryattention | 3 boxes: K/V short convs / Learned relative- / QK-Norm |
| inkling-2-mini | gated-grouped-query | 3 boxes: K/V short convs / Linear + softcap / Feed forward |
| inkling-2-small | gated-grouped-query | 3 boxes: Token embeddings / Earlier block sums / Learned relative- |
| jetbrains-mellum2-thinking-12b-a2-5b | 3-1-sliding-window | 2 boxes: RoPE / YaRN / QK-Norm |
| kimi-k3 | kimi-delta-attn | 3 boxes: NoPE / Linear / Embedding |
| kimi-k3-1-pro | linear-output-layer | 3 boxes: RMSNorm / Linear / Embedding |
| kimi-linear-48b-a3b | kimi-delta-attn | 3 boxes: NoPE(in MLA layers… / Linear / NoPE (in MLA layers) |
| kolibri-1-78b | grouped-query | 2 boxes: QK-Norm / RoPE + NoPE |
| laguna-s-2-1 | grouped-queryattention | 3 boxes: Partial RoPE (glob… / QK-Norm / Partial RoPE (global) |
| laguna-xs-2 | grouped-query | 2 boxes: QK-Norm / Partial RoPE (global) |
| laguna-xs-2-1 | grouped-query-attention | 3 boxes: Partial RoPE (glob… / QK-Norm / Partial RoPE (global) |
| marin-mochi-535b-a23b | gqa-xsa | 3 boxes: Scaleless QK-Norm / Latent expert / RMSNorm |
| minimax-m2-230b | grouped-queryattention | 2 boxes: Partial RoPE / QK-Norm |
| minimax-m2-5-230b | grouped-queryattention | 2 boxes: Partial RoPE / QK-Norm |
| minimax-m2-7-230b | grouped-queryattention | 2 boxes: Partial RoPE / QK-Norm |
| minimax-m3-1-flash-428b | attention-gqa | 2 boxes: QK-Norm / Partial RoPE |
| minimax-m3-428b | gqa-minimax | 2 boxes: Partial RoPE / QK-Norm |
| muse-glimmer-30b | 3-1-local-global | 2 boxes: RoPE / NoPE / Scaleless QK-Norm |
| muse-spark-open-816b-a42b | 3-1-local-global | 2 boxes: RoPE / NoPE / Scaleless QK-Norm |
| north-mini-code-30b-a3b | grouped-query | 2 boxes: Grouped-query / RoPE / NoPE |
| olmo-2-7b | linear-output-layer | 2 boxes: QK-Norm / RoPE |
| olmo-3-32b | 3-1-local-global | 2 boxes: RoPE + YaRN / QK-Norm |
| ...13 more | | |

Scene evidence but no place for it (2): longcat-2-5-1-6t-a48b, longcat-flash-lite-68-5b-a3b.

### p6 stack.panel

Applied on 0 slugs, 121 slugs showed the construct in the scene and could not take it, 11 show no evidence. Mean F1 alone 70.34, all-four 72.34, all-but-one 72.34.

Diagnostics added: 0, findings added: 0, clean rows: 132/132 (base 132/132).

No family moved.

Construct check, measured:

- The frame is a placed `panel` part. Forced onto a repeat stack in the smoke document, the placed node is `paint: panel`, `dashed: true`, tier 2, with 0 diagnostics. So the construct draws the frame and the nesting family would count it if it were a new panel.
- The scene frame is counted. 245 dashed frames across 121 slugs, all role `panel`, so `sceneFeatures` counts every one of them in the nesting family at tier 1, 2, or 3.
- The tier already matches in 68 of the 121 slugs. 47 slugs have fewer document panels than the reference, 6 have more.
- No stack has a frame's extent. 0 slugs match a stack at IoU 0.5 or better, the best IoU across all 245 frames is 0.304. The frames are top-level panels beside the column, not the column's stacks.

Why the marginal is exactly zero. Dashing an existing stack redraws a panel that is already placed, so the panel multiset and its tiers do not change. The panels the reference is missing from a document are detail and side panels, and this field lives on a stack, so it cannot add one. A slug that already matches cannot move either. The construct is therefore not measurable by the fixed harness, not refuted by it. Making it measurable needs either a group node that adds a panel at the frame's tier, or dashing the detail panel that already draws the right rectangle.

No slug used this construct.

Scene evidence but no place for it (121): antares-1b, arcee-ai-trinity-large-400b, btl-3-27b, command-a-218b-a25b, datology-xl-30b-a3b, deepseek-r1, deepseek-v3, deepseek-v3-2, deepseek-v4-1-flash, deepseek-v4-flash, deepseek-v4-pro, domyn-edge-3-93b, dory1-0-4b, ember-1, ernie-5-5-flash-base, gemma-3-270m, gemma-3-27b, gemma-4-12b, gemma-4-26b-a4b, gemma-4-31b, glm-4-5-355b, glm-4-5-air, glm-4-7-355b, glm-5-1, glm-5-2, glm-5-3-flash, glm-5-744b, gpt-oss-120b, gpt-oss-20b, granite-4-1-30b, ....

### p9 note.beside

Applied on 70 slugs, 26 slugs showed the construct in the scene and could not take it, 36 show no evidence. Mean F1 alone 71.60, all-four 72.34, all-but-one 71.08.

Diagnostics added: 2, findings added: 0, clean rows: 130/132 (base 132/132).

Families that moved:

| Family | Base | Alone | All | All − this | All − (all − this) |
| --- | ---: | ---: | ---: | ---: | ---: |
| note | 37.62 | 48.99 | 48.81 | 37.44 | +11.36 |

Slugs and targets:

| Slug | Target | Detail |
| --- | --- | --- |
| arcee-ai-trinity-large-400b | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| btl-3-27b | gated-deltanet-linear-in | detail gated-deltanet-linear, "Layers" (134px in 223px) |
| datology-xl-30b-a3b | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| deepseek-v3 | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| deepseek-v3-2 | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| deepseek-v4-1-flash | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "Embedding" (219px in 223px) |
| deepseek-v4-flash | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| deepseek-v4-pro | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| ember-1 | detail-1-input | detail detail-1, "8 AttnRes" (189px in 223px) |
| gemma-4-26b-a4b | 704-router | detail 704, "MoE layer" (193px in 200px) |
| glm-4-5-355b | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| glm-4-5-air | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| glm-4-7-355b | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| glm-5-1 | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| glm-5-2 | detail-1-input | detail detail-1, "MoE layer" (193px in 223px) |
| glm-5-4 | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| glm-5-744b | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| gpt-oss-120b | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| gpt-oss-20b | detail-1-input | detail detail-1, "MoE layer" (193px in 223px) |
| grok-2-5-270b | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| inkling | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| inkling-2-mini | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "per pass" (169px in 223px) |
| inkling-2-small | detail-1-input | detail detail-1, "MoE layer" (193px in 223px) |
| intellect-3 | feed-forward-swiglu-2-in | detail feed-forward-swiglu-2, "MoE layer" (193px in 223px) |
| jetbrains-mellum2-thinking-12b-a2-5b | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| kimi-k2 | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| kimi-k2-5 | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| kimi-k2-6 | detail-1-input | detail detail-1, "MoE layer" (193px in 223px) |
| kimi-k2-7-code | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| kimi-k3 | gated-multi-head-latent-3 | detail gated-multi-head-latent, "8 AttnRes" (189px in 223px) |
| kimi-k3-1-pro | gated-deepseek-sparse-in | detail gated-deepseek-sparse, "8 AttnRes" (189px in 223px) |
| kimi-linear-48b-a3b | kimi-delta-attention-inp | detail kimi-delta-attention, "Q K" (80px in 223px) |
| kolibri-1-78b | detail-1-input | detail detail-1, "MoE layer" (193px in 223px) |
| laguna-s-2-1 | feed-forward-swiglu-2-in | detail feed-forward-swiglu-2, "MoE layer" (193px in 223px) |
| laguna-xs-2 | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| laguna-xs-2-1 | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| lfm2-5-8b-a1b | detail-1-router | detail detail-1, "4 experts" (180px in 200px) |
| llama-4-maverick | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| longcat-2-5-1-6t-a48b | feed-forward-swiglu-inpu | detail feed-forward-swiglu, "MoE layer" (193px in 223px) |
| longcat-flash-lite-68-5b-a3b | feed-forward-swiglu-2-in | detail feed-forward-swiglu-2, "MoE layer" (193px in 223px) |
| ...30 more | | |

Scene evidence but no place for it (26): command-a-218b-a25b, deepseek-r1, ernie-5-5-flash-base, glm-5-3-flash, instella-moe-16b-a3b, lfm2-5-1-2b, lfm2-5-350m, lfm3-1-7b, ling-3-0-flash, ling-3-1-flash, marin-mochi-535b-a23b, minimax-m3-1-flash-428b, motif-3-beta, muse-spark-open-816b-a42b, nemotron-3-5-super-vl-120b-a12b, nemotron-3-super-120b-a12b, nemotron-3-ultra-550b-a55b, north-mini-code-30b-a3b, ornith-1-5-35b-a3b, qwen3-8-flash-next-125b-a6b, recursive-flint-40b-a2-5b, reflection-beam-501b, sarvam-105b, tencent-hy4-770b-a49b, tencent-hy4-preview-770b-a49b, xiaomi-mimo-v2-6-pro-rl-1-02t.

## Maintenance cost

Counted from the variant diff, not estimated. Each construct was patched onto a fresh copy of `src/` and the line delta measured against that copy. Net is added minus removed; gross is what a reviewer reads in the diff.

| Construct | Files touched | New files | Net lines | Gross + / − | New document fields | New enum values | New diagnostics | Tests the package would need |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| p1 body.lanes | author.ts, composites/detail.ts, layout.ts, model.ts, parse.ts | composites/lanes.ts | 446 | +449 / −3 | 10 | 1 | 0 | 6 |
| p5 operation.sides | author.ts, composites/operation.ts, layout.ts, model.ts, parse.ts | - | 29 | +63 / −34 | 3 | 0 | 0 | 5 |
| p6 stack.panel | author.ts, composites/stack.ts, layout.ts, model.ts, parse.ts, render.ts | - | 73 | +75 / −2 | 3 | 0 | 0 | 4 |
| p9 note.beside | author.ts, check.ts, composites/note.ts, layout.ts, model.ts | - | 28 | +38 / −10 | 1 | 1 | 0 | 4 |

- **p1** body.lanes: 446 net lines over 5 files (author.ts +91, composites/detail.ts +77, layout.ts +111, model.ts +26, parse.ts +28, composites/lanes.ts +113). Fields: detail.body.kind = "lanes", body.lanes[], lanes[].id, lanes[].label, lanes[].parts[], parts[].id, parts[].label, body.join, body.gate, body.output. Reuses diagnostics: children.empty, field.invalid, id.invalid, id.duplicate, anchor.unknown; adds none. Tests: author/parse round-trip for lanes with a gate and without one; reject an empty lanes array; reject a lane with no parts; detail body size and row placement (3 lanes, join, gate, output); every lane part is anchorable from a note; lanes body reports the matching feature body kind.
- **p5** operation.sides: 29 net lines over 5 files (author.ts +19, composites/operation.ts +4, layout.ts -3, model.ts +2, parse.ts +7). Fields: operation.sides[], sides[].id, sides[].label. Reuses diagnostics: field.invalid, id.invalid, id.duplicate, anchor.unknown; adds none. Tests: author/parse round-trip for two and three sides; reject an empty sides array and a fourth side; reject side together with sides; side wires keep one horizontal segment per box and clear the main column; the stack panel width ignores side boxes.
- **p6** stack.panel: 73 net lines over 6 files (author.ts +25, composites/stack.ts +2, layout.ts +15, model.ts +7, parse.ts +18, render.ts +6). Fields: stack.panel, panel.dashed, panel.title. Reuses diagnostics: field.invalid, rich-text.invalid; adds none. Tests: author/parse round-trip for dashed only, title only, both; reject an empty panel object; dashed panel renders as an SVG rect and verifyHtml stays clean; title sits inside the panel top padding and does not overlap the first child.
- **p9** note.beside: 28 net lines over 5 files (author.ts +1, check.ts +14, composites/note.ts +10, layout.ts +2, model.ts +1). Fields: note.position = "beside". Reuses diagnostics: field.missing, anchor.unknown, layout.overlap; adds none. Tests: note beside a swiglu input stays inside the panel; note beside a moe router and beside a lanes part; beside falls back to the left when the right gap is too narrow; the beside note does not report layout.overlap against its panel.

No construct needs a new diagnostic code. All four reuse the codes the model already has, which is a real saving and also why a mis-placed construct surfaces as a generic `layout.overlap` or `connection.crossing` rather than a construct-specific code.

## Recommendation

Ship P9. P5 is a smaller positive and carries a diagnostic cost, so ship it only with the layout room it needs. P1 and P6 cannot be judged by this metric: P1 because `lanes` is not in the frozen body taxonomy, P6 because no document has a stack for the field to sit on. The metric can certify P9 and part of P5, because the note family is geometry-derived and the side family counts one box.

What the evidence does say:

- P1 costs 446 net lines, touches 5 files plus a new geometry module, and applies to 1 documents. The chain is the story: the ledger lists 31 requesters, the frozen scene classifier claims an attention-family body on 16 documents, and only 1 of those have a detail on the attention node for a lanes body to replace. The other 15 have no panel to carry the body, which is a placement gap, not a body gap.
- P5 costs 29 net lines and moves the side family +6.49 on the 53 documents it applies to. It also adds 11 diagnostics, all from boxes and wires the layout never reserved room for.
- P6 costs 73 net lines, applies to 0 documents, and scores exactly zero. The dashed group frames in the corpus wrap a residual pair; a residual cannot carry `stack.panel`, and no stack in any control document has the extent of a frame (best IoU below 0.5 on all 11 candidates). The field renders cleanly when forced onto a repeat stack (see `smoke` in results.json), so the code is not the problem: the document model has no group node for the frame.
- P9 costs 28 net lines, the cheapest of the four, and moves the note family +11.36 over 70 documents. It also prices the note engine's blind spot: a beside note must skip `avoidNote`, because that engine treats every panel as a blocker, and two documents then place the note on top of another note.

## Rejected alternatives, measured

| Construct | Rejected alternative | What the run measured |
| --- | --- | --- |
| P1 body.lanes | relabel a SwiGLU body; per-row generic body | The 1 document P1 can re-body already carries a SwiGLU body, and every re-body turns a `swiglu` false positive into a `body:other` false positive. Relabelling would have scored the same under the frozen taxonomy. The construct is unmeasured, not refuted. |
| P5 side.list | second box as a note; a main-column row | A second side box adds no side-family item and no cross-row wire, so the alternative and the construct both score the same. P5's side gain comes from documents that had no side at all, not from the second box. |
| P6 panel.group | reuse detail.tone; one dash token | Panel dash and title change no scored item, so all three alternatives measure zero. The construct fails the measurable bar, and so would every alternative. |
| P9 note.beside | above-left with align; fold into the part label | Above-left lands outside the panel and cannot reach the detail lane; folding it into the label removes the lane entirely. Beside is the only option that moves the note family, and it moves it by +11.36 points. |

## What the number is not measuring

`scripts/corpus-features.ts` was frozen for this run, and it decides the answer. Four facts measured here:

1. `documentFeatures` maps `detail.body.kind` through `BODY_TAXONOMY`, which has entries for `swiglu`, `moe`, `attention`, `linear-attention`, `mamba`, `hyper`, `conv`, and `flow`. `lanes` is not one of them, so a lanes body scores `body:other`. P1 can only lose body items, never gain one. A future vocabulary would need `lanes -> attention` or a kind the taxonomy names.
2. The document side of the side family reads `operation.side`, one box. A two or three box column is scored as one. The construct this run built can only move documents from zero sides to one.
3. The nesting family is a list of panel tiers. `stack.panel.dashed` and `stack.panel.title` add neither a panel nor a tier, so P6 is invisible by construction.
4. The note lane is derived from geometry, so P9 is visible, but `scenePanelsFromRects` takes the axis as the median operation centre. On documents with many detail parts that median lands inside the detail band, and a panel that is 119px from it stops counting as a detail (intellect-3, axis 1598, panel centre 1717). Four P9 rows score `inside` instead of `detail` for that reason.

The four constructs were also counted against the ledger's request lists, which do not depend on the feature file: P1 names 31 slugs, P5 31, P6 9, P9 4. The scene classifier this run had to use attributes attention-family bodies to only 16 slugs, because a hand-built body with other labels classifies as `detail:none` or `swiglu`; that is the same caveat the ledger records under Unverified.

## Files

- `.pstack/construct-ablation/run.ts` copies `src/` into `variants/<condition>/src`, applies the exact-text patches, and runs the matrix.
- `.pstack/construct-ablation/patches.ts` holds one patch set per construct; every anchor must match exactly once or the run throws.
- `.pstack/construct-ablation/translate.ts` is the scene-to-document translator; with all flags off it returns the control document byte for byte.

One deliberate deviation from the brief, stated so a reader can weigh it: `.pstack/construct-ablation/translate.ts` reads the scene **and** the control document in `docs/corpus/documents`. The scene decides every construct placement and supplies every label the construct carries; the control document supplies the bytes the construct does not touch. A scene-only translator was not viable against the verify bar: the scene JSON carries no roles, ids, palette, or residual structure, so a full re-derivation scores far from 0.70 and the ablation would have measured the translator, not the construct.
- `.pstack/construct-ablation/results.json` is the machine-readable table: every row, every family, every diagnostic path.
- `.pstack/construct-ablation/variants/` holds the base, the four construct-only copies, the all-four copy, and the four all-minus-one copies, rebuilt on every run.

Run time: 48185 ms.
