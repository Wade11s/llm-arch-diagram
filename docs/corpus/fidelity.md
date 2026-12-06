# Corpus feature fidelity

132 documents scored against the scene oracle. 132 are clean (0 diagnostics, 0 verifyHtml findings). 0 match every feature family exactly.

| Family | Items | Precision | Recall | F1 | Exact rows |
| --- | ---: | ---: | ---: | ---: | ---: |
| nesting | 534 | 98.4 | 80.1 | 88.3 | 73/132 |
| repeat | 328 | 96.7 | 72.3 | 82.7 | 89/132 |
| residual | 221 | 91.7 | 55.2 | 68.9 | 75/132 |
| side | 221 | 96.7 | 39.4 | 55.9 | 58/132 |
| body | 226 | 84.2 | 63.7 | 72.5 | 71/132 |
| moe | 142 | 79.5 | 62.7 | 70.1 | 95/132 |
| note | 627 | 95.3 | 26.2 | 41.1 | 0/132 |
| crossrow | 49 | 100.0 | 0.0 | 0.0 | 109/132 |
| operator | 408 | 86.2 | 64.2 | 73.6 | 44/132 |

Mean per-row F1 across the nine families: 70.3.

Per-row F1 distribution over the corpus:

| Family | min | p25 | median | p75 | max |
| --- | ---: | ---: | ---: | ---: | ---: |
| nesting | 42.9 | 80.0 | 100.0 | 100.0 | 100.0 |
| repeat | 20.0 | 80.0 | 100.0 | 100.0 | 100.0 |
| residual | 0.0 | 0.0 | 100.0 | 100.0 | 100.0 |
| side | 0.0 | 16.7 | 66.7 | 100.0 | 100.0 |
| body | 0.0 | 50.0 | 100.0 | 100.0 | 100.0 |
| moe | 0.0 | 50.0 | 100.0 | 100.0 | 100.0 |
| note | 0.0 | 0.0 | 36.7 | 59.5 | 85.7 |
| crossrow | 0.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| operator | 0.0 | 50.0 | 77.5 | 100.0 | 100.0 |

| Slug | Diagnostics | verifyHtml | Mismatched families |
| --- | ---: | ---: | --- |
| antares-1b | 0 | 0 | note |
| arcee-ai-trinity-large-400b | 0 | 0 | repeat, residual, side, note, operator |
| btl-3-27b | 0 | 0 | side, body, note, operator |
| command-a-218b-a25b | 0 | 0 | nesting, repeat, residual, body, moe, note, crossrow, operator |
| datology-xl-30b-a3b | 0 | 0 | moe, note |
| deepseek-r1 | 0 | 0 | repeat, note |
| deepseek-v3 | 0 | 0 | note |
| deepseek-v3-2 | 0 | 0 | residual, side, note, operator |
| deepseek-v4-1-flash | 0 | 0 | nesting, repeat, residual, side, body, moe, note, operator |
| deepseek-v4-flash | 0 | 0 | nesting, repeat, residual, side, body, moe, note, crossrow, operator |
| deepseek-v4-pro | 0 | 0 | nesting, residual, side, body, moe, note, crossrow, operator |
| domyn-edge-3-93b | 0 | 0 | repeat, side, note |
| dory1-0-4b | 0 | 0 | side, note |
| ember-1 | 0 | 0 | nesting, side, body, note, crossrow, operator |
| ernie-5-5-flash-base | 0 | 0 | nesting, side, body, moe, note, crossrow, operator |
| gemma-3-270m | 0 | 0 | nesting, side, body, note, operator |
| gemma-3-27b | 0 | 0 | nesting, side, body, note, operator |
| gemma-4-12b | 0 | 0 | nesting, residual, side, body, note, operator |
| gemma-4-26b-a4b | 0 | 0 | nesting, residual, side, body, moe, note, operator |
| gemma-4-31b | 0 | 0 | nesting, side, body, note, operator |
| gemma-4-e2b | 0 | 0 | nesting, side, body, note, operator |
| gemma-4-e4b | 0 | 0 | nesting, body, note, operator |
| glm-4-5-355b | 0 | 0 | note |
| glm-4-5-air | 0 | 0 | note |
| glm-4-7-355b | 0 | 0 | residual, note, operator |
| glm-5-1 | 0 | 0 | body, moe, note, operator |
| glm-5-2 | 0 | 0 | residual, side, note, operator |
| glm-5-3-flash | 0 | 0 | nesting, repeat, body, moe, note, operator |
| glm-5-4 | 0 | 0 | side, note |
| glm-5-744b | 0 | 0 | residual, side, note, operator |
| gpt-2-xl-1-5b | 0 | 0 | nesting, note |
| gpt-oss-120b | 0 | 0 | residual, side, note, operator |
| gpt-oss-20b | 0 | 0 | nesting, residual, side, body, moe, note, operator |
| granite-4-1-30b | 0 | 0 | repeat, residual, side, note, operator |
| grok-2-5-270b | 0 | 0 | nesting, residual, side, body, note, operator |
| inkling | 0 | 0 | side, note |
| inkling-2-mini | 0 | 0 | nesting, repeat, residual, side, body, note, crossrow, operator |
| inkling-2-small | 0 | 0 | residual, side, moe, note, crossrow, operator |
| instella-moe-16b-a3b | 0 | 0 | nesting, body, moe, note, operator |
| intellect-3 | 0 | 0 | nesting, body, note, operator |
| jetbrains-mellum2-thinking-12b-a2-5b | 0 | 0 | residual, side, note, operator |
| kimi-k2 | 0 | 0 | note |
| kimi-k2-5 | 0 | 0 | residual, note, operator |
| kimi-k2-6 | 0 | 0 | repeat, residual, side, moe, note, operator |
| kimi-k2-7-code | 0 | 0 | residual, moe, note, operator |
| kimi-k3 | 0 | 0 | residual, side, body, note, crossrow, operator |
| kimi-k3-1-pro | 0 | 0 | nesting, repeat, residual, side, body, note, crossrow, operator |
| kimi-linear-48b-a3b | 0 | 0 | nesting, repeat, residual, side, body, note, operator |
| kolibri-1-78b | 0 | 0 | nesting, side, body, moe, note, operator |
| laguna-s-2-1 | 0 | 0 | nesting, residual, side, body, note, operator |
| laguna-xs-2 | 0 | 0 | residual, side, moe, note, operator |
| laguna-xs-2-1 | 0 | 0 | nesting, residual, side, body, moe, note, operator |
| lfm2-5-1-2b | 0 | 0 | nesting, repeat, body, note |
| lfm2-5-350m | 0 | 0 | nesting, repeat, body, note |
| lfm2-5-8b-a1b | 0 | 0 | nesting, repeat, body, note |
| lfm3-1-7b | 0 | 0 | nesting, repeat, body, note |
| ling-2-5-1t | 0 | 0 | note |
| ling-2-6-1t | 0 | 0 | note |
| ling-3-0-flash | 0 | 0 | nesting, residual, side, body, note, operator |
| ling-3-1-flash | 0 | 0 | repeat, body, note, operator |
| llama-3-2-1b | 0 | 0 | residual, side, note, operator |
| llama-3-2-3b | 0 | 0 | residual, body, note, crossrow, operator |
| llama-3-8b | 0 | 0 | repeat, note |
| llama-4-maverick | 0 | 0 | note |
| longcat-2-5-1-6t-a48b | 0 | 0 | repeat, side, note |
| longcat-flash-lite-68-5b-a3b | 0 | 0 | nesting, residual, side, body, note, operator |
| marin-mochi-535b-a23b | 0 | 0 | nesting, repeat, side, body, note, crossrow |
| minimax-m2-230b | 0 | 0 | repeat, side, note |
| minimax-m2-5-230b | 0 | 0 | residual, side, note, operator |
| minimax-m2-7-230b | 0 | 0 | nesting, residual, side, body, note, operator |
| minimax-m3-1-flash-428b | 0 | 0 | side, moe, note |
| minimax-m3-428b | 0 | 0 | residual, side, note, operator |
| mistral-large-3 | 0 | 0 | note |
| mistral-large-4 | 0 | 0 | repeat, side, body, moe, note, operator |
| mistral-small-3-1-24b | 0 | 0 | repeat, residual, side, note, operator |
| mistral-small-4 | 0 | 0 | residual, side, moe, note, operator |
| motif-3-beta | 0 | 0 | nesting, repeat, residual, body, moe, note, crossrow, operator |
| muse-glimmer-30b | 0 | 0 | repeat, side, note |
| muse-spark-open-816b-a42b | 0 | 0 | nesting, residual, side, body, moe, note, crossrow, operator |
| naive-n0-5-flash-309b | 0 | 0 | note |
| nanbeige-4-1-3b | 0 | 0 | nesting, residual, body, note, operator |
| nanbeige-4-2-3b | 0 | 0 | repeat, side, note |
| nanbeige-4-3-33b | 0 | 0 | residual, note, operator |
| nemotron-3-5-lightning-30b-a3b | 0 | 0 | nesting, repeat, body, note, operator |
| nemotron-3-5-super-vl-120b-a12b | 0 | 0 | nesting, repeat, body, moe, note, operator |
| nemotron-3-nano-30b-a3b | 0 | 0 | nesting, repeat, body, moe, note, operator |
| nemotron-3-nano-4b | 0 | 0 | nesting, repeat, body, note |
| nemotron-3-super-120b-a12b | 0 | 0 | nesting, repeat, body, moe, note, operator |
| nemotron-3-ultra-550b-a55b | 0 | 0 | nesting, repeat, body, moe, note, operator |
| north-mini-code-30b-a3b | 0 | 0 | nesting, side, body, moe, note, crossrow, operator |
| nous-research-arete-27b | 0 | 0 | residual, side, note, operator |
| olala-v1-0-mini-7a1b | 0 | 0 | body, moe, note, operator |
| olmo-2-7b | 0 | 0 | repeat, side, note, crossrow |
| olmo-3-32b | 0 | 0 | repeat, residual, side, note, operator |
| olmo-3-7b | 0 | 0 | repeat, residual, side, note, operator |
| ornith-1-5-35b-a3b | 0 | 0 | nesting, residual, side, body, note, operator |
| ouro-thinking-2-6b | 0 | 0 | residual, note, operator |
| phi-4 | 0 | 0 | repeat, residual, side, note, operator |
| qwen3-0-6b | 0 | 0 | residual, side, note, crossrow, operator |
| qwen3-235b-a22b | 0 | 0 | note |
| qwen3-30b-a3b | 0 | 0 | nesting, body, moe, note, operator |
| qwen3-32b | 0 | 0 | note |
| qwen3-4b | 0 | 0 | note |
| qwen3-5-397b | 0 | 0 | residual, side, note, operator |
| qwen3-6-27b | 0 | 0 | nesting, body, note, operator |
| qwen3-6-35b-a3b | 0 | 0 | body, note, operator |
| qwen3-8-27b | 0 | 0 | nesting, repeat, body, note, operator |
| qwen3-8-flash-next-125b-a6b | 0 | 0 | nesting, repeat, side, note, crossrow |
| qwen3-8b | 0 | 0 | residual, note, operator |
| qwen3-coder-flash-30b-a3b | 0 | 0 | nesting, side, body, moe, note, operator |
| qwen3-next-80b-a3b | 0 | 0 | nesting, note |
| recursive-flint-40b-a2-5b | 0 | 0 | nesting, residual, side, body, moe, note, operator |
| reflection-beam-501b | 0 | 0 | repeat, side, note |
| sarvam-105b | 0 | 0 | nesting, residual, body, moe, note, operator |
| sarvam-30b | 0 | 0 | nesting, side, body, moe, note, operator |
| smollm3-3b | 0 | 0 | side, note, crossrow |
| solar-open-2 | 0 | 0 | nesting, residual, side, note, crossrow, operator |
| soofi-s-30b-a3b | 0 | 0 | nesting, repeat, body, note, operator |
| step-3-5-flash-196b | 0 | 0 | side, moe, note |
| step-5-preview-600b | 0 | 0 | residual, side, moe, note, operator |
| tencent-hy3-preview-295b-a21b | 0 | 0 | side, moe, note |
| tencent-hy4-770b-a49b | 0 | 0 | nesting, repeat, side, note, crossrow |
| tencent-hy4-preview-770b-a49b | 0 | 0 | nesting, note, crossrow |
| tiny-aya-3-35b | 0 | 0 | repeat, side, note, crossrow |
| vibethinker-3b | 0 | 0 | residual, note, operator |
| xiaomi-mimo-v2-5-310b | 0 | 0 | residual, note, crossrow, operator |
| xiaomi-mimo-v2-5-pro-1-02t | 0 | 0 | note |
| xiaomi-mimo-v2-6-flash-rl-309b | 0 | 0 | residual, side, note, operator |
| xiaomi-mimo-v2-6-pro-rl-1-02t | 0 | 0 | nesting, body, moe, note, operator |
| xiaomi-mimo-v2-flash-309b | 0 | 0 | note |
| xlstm-7b | 0 | 0 | nesting, body, note, operator |
| zaya1-8b | 0 | 0 | repeat, residual, side, note, operator |
