# Corpus feature fidelity

5 documents scored against the scene oracle. 4 are clean (0 diagnostics, 0 verifyHtml findings). 0 match every feature family exactly.

| Family | Items | Precision | Recall | F1 | Exact rows |
| --- | ---: | ---: | ---: | ---: | ---: |
| nesting | 19 | 94.4 | 89.5 | 91.9 | 4/5 |
| repeat | 15 | 100.0 | 80.0 | 88.9 | 3/5 |
| residual | 6 | 75.0 | 100.0 | 85.7 | 4/5 |
| side | 5 | 100.0 | 60.0 | 75.0 | 3/5 |
| body | 7 | 83.3 | 71.4 | 76.9 | 3/5 |
| moe | 2 | 100.0 | 100.0 | 100.0 | 5/5 |
| note | 22 | 88.2 | 68.2 | 76.9 | 0/5 |
| crossrow | 0 | 100.0 | 100.0 | 100.0 | 5/5 |
| operator | 11 | 78.6 | 100.0 | 88.0 | 3/5 |

Mean per-row F1 across the nine families: 87.2.

| Slug | Diagnostics | verifyHtml | Mismatched families |
| --- | ---: | ---: | --- |
| dory1-0-4b | 0 | 0 | residual, side, note, operator |
| gemma-4-12b | 0 | 0 | side, note |
| gpt-2-xl-1-5b | 0 | 0 | body, note, operator |
| lfm3-1-7b | 0 | 0 | nesting, repeat, body, note |
| mistral-large-4 | 0 | 1 | repeat, note |
