# Corpus parity

132 references, device pixel ratio 1, reference canvas size. `delta` is current minus the reference recreation; 0 would mean the library renders as close to the WebP as the HTML recreation does.

| Distribution | min | p25 | median | p75 | max | mean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Reference HTML vs WebP | 0.6951 | 0.7680 | 0.7865 | 0.8137 | 0.8822 | 0.7908 |
| Library vs WebP | 0.6172 | 0.7148 | 0.7353 | 0.7606 | 0.8179 | 0.7370 |
| Delta | -0.1290 | -0.0664 | -0.0518 | -0.0411 | -0.0095 | -0.0538 |

At epsilon 0, 0 of 132 pass. The epsilon that would pass all 132 is 0.1290.

The largest deficits:

| Slug | Reference vs WebP | Library vs WebP | Delta |
| --- | ---: | ---: | ---: |
| grok-2-5-270b | 0.7959 | 0.6669 | -0.1290 |
| jetbrains-mellum2-thinking-12b-a2-5b | 0.8301 | 0.7262 | -0.1039 |
| datology-xl-30b-a3b | 0.8497 | 0.7464 | -0.1033 |
| laguna-s-2-1 | 0.7847 | 0.6853 | -0.0994 |
| minimax-m3-428b | 0.8142 | 0.7176 | -0.0966 |
| smollm3-3b | 0.8767 | 0.7821 | -0.0946 |
| lfm2-5-8b-a1b | 0.8196 | 0.7285 | -0.0911 |
| command-a-218b-a25b | 0.7871 | 0.6990 | -0.0880 |
| xiaomi-mimo-v2-5-310b | 0.7917 | 0.7058 | -0.0859 |
| longcat-flash-lite-68-5b-a3b | 0.7837 | 0.6979 | -0.0858 |
| mistral-large-4 | 0.8005 | 0.7150 | -0.0855 |
| qwen3-8-flash-next-125b-a6b | 0.7585 | 0.6733 | -0.0851 |

| Slug | Reference vs WebP | Library vs WebP | Delta | Pass |
| --- | ---: | ---: | ---: | --- |
| antares-1b | 0.8822 | 0.8024 | -0.0798 | no |
| arcee-ai-trinity-large-400b | 0.7688 | 0.7070 | -0.0618 | no |
| btl-3-27b | 0.7912 | 0.7164 | -0.0748 | no |
| command-a-218b-a25b | 0.7871 | 0.6990 | -0.0880 | no |
| datology-xl-30b-a3b | 0.8497 | 0.7464 | -0.1033 | no |
| deepseek-r1 | 0.7631 | 0.7379 | -0.0251 | no |
| deepseek-v3 | 0.7751 | 0.7417 | -0.0334 | no |
| deepseek-v3-2 | 0.7850 | 0.7239 | -0.0611 | no |
| deepseek-v4-1-flash | 0.6951 | 0.6172 | -0.0779 | no |
| deepseek-v4-flash | 0.7463 | 0.6956 | -0.0507 | no |
| deepseek-v4-pro | 0.7358 | 0.6971 | -0.0387 | no |
| domyn-edge-3-93b | 0.8274 | 0.7766 | -0.0507 | no |
| dory1-0-4b | 0.7753 | 0.7372 | -0.0381 | no |
| ember-1 | 0.7313 | 0.7167 | -0.0146 | no |
| ernie-5-5-flash-base | 0.7314 | 0.6988 | -0.0326 | no |
| gemma-3-270m | 0.8454 | 0.7924 | -0.0530 | no |
| gemma-3-27b | 0.8417 | 0.7816 | -0.0601 | no |
| gemma-4-12b | 0.8251 | 0.7738 | -0.0514 | no |
| gemma-4-26b-a4b | 0.7959 | 0.7591 | -0.0367 | no |
| gemma-4-31b | 0.7988 | 0.7846 | -0.0142 | no |
| gemma-4-e2b | 0.8097 | 0.7729 | -0.0369 | no |
| gemma-4-e4b | 0.8246 | 0.7772 | -0.0474 | no |
| glm-4-5-355b | 0.7773 | 0.7392 | -0.0381 | no |
| glm-4-5-air | 0.7795 | 0.7381 | -0.0414 | no |
| glm-4-7-355b | 0.7681 | 0.7280 | -0.0401 | no |
| glm-5-1 | 0.7781 | 0.7202 | -0.0578 | no |
| glm-5-2 | 0.7846 | 0.7271 | -0.0575 | no |
| glm-5-3-flash | 0.7530 | 0.7074 | -0.0456 | no |
| glm-5-4 | 0.7388 | 0.6681 | -0.0707 | no |
| glm-5-744b | 0.7881 | 0.7322 | -0.0559 | no |
| gpt-2-xl-1-5b | 0.8261 | 0.7935 | -0.0327 | no |
| gpt-oss-120b | 0.8094 | 0.7451 | -0.0644 | no |
| gpt-oss-20b | 0.8124 | 0.7605 | -0.0519 | no |
| granite-4-1-30b | 0.8591 | 0.7908 | -0.0683 | no |
| grok-2-5-270b | 0.7959 | 0.6669 | -0.1290 | no |
| inkling | 0.7544 | 0.7062 | -0.0482 | no |
| inkling-2-mini | 0.7089 | 0.6665 | -0.0424 | no |
| inkling-2-small | 0.7366 | 0.6879 | -0.0487 | no |
| instella-moe-16b-a3b | 0.7589 | 0.7136 | -0.0453 | no |
| intellect-3 | 0.7670 | 0.7224 | -0.0447 | no |
| jetbrains-mellum2-thinking-12b-a2-5b | 0.8301 | 0.7262 | -0.1039 | no |
| kimi-k2 | 0.7854 | 0.7199 | -0.0656 | no |
| kimi-k2-5 | 0.7725 | 0.7262 | -0.0462 | no |
| kimi-k2-6 | 0.7966 | 0.7352 | -0.0615 | no |
| kimi-k2-7-code | 0.7885 | 0.7248 | -0.0636 | no |
| kimi-k3 | 0.7399 | 0.6977 | -0.0422 | no |
| kimi-k3-1-pro | 0.7331 | 0.6803 | -0.0528 | no |
| kimi-linear-48b-a3b | 0.7846 | 0.7370 | -0.0476 | no |
| kolibri-1-78b | 0.7644 | 0.7431 | -0.0213 | no |
| laguna-s-2-1 | 0.7847 | 0.6853 | -0.0994 | no |
| laguna-xs-2 | 0.7748 | 0.7030 | -0.0718 | no |
| laguna-xs-2-1 | 0.7420 | 0.7100 | -0.0321 | no |
| lfm2-5-1-2b | 0.8013 | 0.7572 | -0.0440 | no |
| lfm2-5-350m | 0.8436 | 0.7608 | -0.0828 | no |
| lfm2-5-8b-a1b | 0.8196 | 0.7285 | -0.0911 | no |
| lfm3-1-7b | 0.8168 | 0.7633 | -0.0535 | no |
| ling-2-5-1t | 0.7691 | 0.7429 | -0.0262 | no |
| ling-2-6-1t | 0.7676 | 0.7372 | -0.0304 | no |
| ling-3-0-flash | 0.7552 | 0.7425 | -0.0127 | no |
| ling-3-1-flash | 0.7471 | 0.7049 | -0.0423 | no |
| llama-3-2-1b | 0.8521 | 0.8043 | -0.0478 | no |
| llama-3-2-3b | 0.8735 | 0.7916 | -0.0819 | no |
| llama-3-8b | 0.8634 | 0.7903 | -0.0731 | no |
| llama-4-maverick | 0.8047 | 0.7302 | -0.0745 | no |
| longcat-2-5-1-6t-a48b | 0.7859 | 0.7132 | -0.0727 | no |
| longcat-flash-lite-68-5b-a3b | 0.7837 | 0.6979 | -0.0858 | no |
| marin-mochi-535b-a23b | 0.7311 | 0.7040 | -0.0271 | no |
| minimax-m2-230b | 0.7852 | 0.7433 | -0.0418 | no |
| minimax-m2-5-230b | 0.7957 | 0.7375 | -0.0582 | no |
| minimax-m2-7-230b | 0.7797 | 0.7213 | -0.0583 | no |
| minimax-m3-1-flash-428b | 0.7719 | 0.7288 | -0.0431 | no |
| minimax-m3-428b | 0.8142 | 0.7176 | -0.0966 | no |
| mistral-large-3 | 0.7784 | 0.7343 | -0.0441 | no |
| mistral-large-4 | 0.8005 | 0.7150 | -0.0855 | no |
| mistral-small-3-1-24b | 0.8611 | 0.8056 | -0.0555 | no |
| mistral-small-4 | 0.7899 | 0.7388 | -0.0511 | no |
| motif-3-beta | 0.7637 | 0.7258 | -0.0379 | no |
| muse-glimmer-30b | 0.8111 | 0.7577 | -0.0534 | no |
| muse-spark-open-816b-a42b | 0.7520 | 0.6757 | -0.0763 | no |
| naive-n0-5-flash-309b | 0.7895 | 0.7257 | -0.0639 | no |
| nanbeige-4-1-3b | 0.8436 | 0.8179 | -0.0258 | no |
| nanbeige-4-2-3b | 0.8466 | 0.7725 | -0.0740 | no |
| nanbeige-4-3-33b | 0.8255 | 0.7886 | -0.0370 | no |
| nemotron-3-5-lightning-30b-a3b | 0.8015 | 0.7382 | -0.0633 | no |
| nemotron-3-5-super-vl-120b-a12b | 0.7799 | 0.7331 | -0.0468 | no |
| nemotron-3-nano-30b-a3b | 0.7636 | 0.7540 | -0.0095 | no |
| nemotron-3-nano-4b | 0.7354 | 0.7154 | -0.0201 | no |
| nemotron-3-super-120b-a12b | 0.7452 | 0.7303 | -0.0149 | no |
| nemotron-3-ultra-550b-a55b | 0.7789 | 0.7134 | -0.0654 | no |
| north-mini-code-30b-a3b | 0.7678 | 0.7236 | -0.0442 | no |
| nous-research-arete-27b | 0.8003 | 0.7309 | -0.0694 | no |
| olala-v1-0-mini-7a1b | 0.8096 | 0.7373 | -0.0723 | no |
| olmo-2-7b | 0.8748 | 0.7952 | -0.0796 | no |
| olmo-3-32b | 0.8243 | 0.7829 | -0.0414 | no |
| olmo-3-7b | 0.8153 | 0.7816 | -0.0338 | no |
| ornith-1-5-35b-a3b | 0.7719 | 0.7514 | -0.0205 | no |
| ouro-thinking-2-6b | 0.7994 | 0.7605 | -0.0388 | no |
| phi-4 | 0.8614 | 0.8018 | -0.0596 | no |
| qwen3-0-6b | 0.8568 | 0.8044 | -0.0524 | no |
| qwen3-235b-a22b | 0.8003 | 0.7491 | -0.0512 | no |
| qwen3-30b-a3b | 0.8339 | 0.7678 | -0.0662 | no |
| qwen3-32b | 0.8468 | 0.7945 | -0.0523 | no |
| qwen3-4b | 0.8283 | 0.7768 | -0.0514 | no |
| qwen3-5-397b | 0.7733 | 0.7268 | -0.0464 | no |
| qwen3-6-27b | 0.7820 | 0.7406 | -0.0415 | no |
| qwen3-6-35b-a3b | 0.7719 | 0.7135 | -0.0584 | no |
| qwen3-8-27b | 0.7879 | 0.7361 | -0.0518 | no |
| qwen3-8-flash-next-125b-a6b | 0.7585 | 0.6733 | -0.0851 | no |
| qwen3-8b | 0.8345 | 0.7823 | -0.0521 | no |
| qwen3-coder-flash-30b-a3b | 0.8030 | 0.7260 | -0.0770 | no |
| qwen3-next-80b-a3b | 0.7874 | 0.7394 | -0.0480 | no |
| recursive-flint-40b-a2-5b | 0.7710 | 0.7409 | -0.0302 | no |
| reflection-beam-501b | 0.7545 | 0.7036 | -0.0509 | no |
| sarvam-105b | 0.7785 | 0.7435 | -0.0350 | no |
| sarvam-30b | 0.7936 | 0.7445 | -0.0491 | no |
| smollm3-3b | 0.8767 | 0.7821 | -0.0946 | no |
| solar-open-2 | 0.7960 | 0.7311 | -0.0649 | no |
| soofi-s-30b-a3b | 0.7592 | 0.7429 | -0.0163 | no |
| step-3-5-flash-196b | 0.7390 | 0.7140 | -0.0251 | no |
| step-5-preview-600b | 0.7796 | 0.7103 | -0.0692 | no |
| tencent-hy3-preview-295b-a21b | 0.7739 | 0.7109 | -0.0630 | no |
| tencent-hy4-770b-a49b | 0.7122 | 0.6768 | -0.0354 | no |
| tencent-hy4-preview-770b-a49b | 0.7279 | 0.6595 | -0.0685 | no |
| tiny-aya-3-35b | 0.8427 | 0.7814 | -0.0613 | no |
| vibethinker-3b | 0.8505 | 0.7870 | -0.0635 | no |
| xiaomi-mimo-v2-5-310b | 0.7917 | 0.7058 | -0.0859 | no |
| xiaomi-mimo-v2-5-pro-1-02t | 0.7944 | 0.7252 | -0.0692 | no |
| xiaomi-mimo-v2-6-flash-rl-309b | 0.7889 | 0.7217 | -0.0672 | no |
| xiaomi-mimo-v2-6-pro-rl-1-02t | 0.7778 | 0.7643 | -0.0135 | no |
| xiaomi-mimo-v2-flash-309b | 0.7824 | 0.7221 | -0.0603 | no |
| xlstm-7b | 0.8135 | 0.7633 | -0.0503 | no |
| zaya1-8b | 0.7871 | 0.7354 | -0.0517 | no |
