# Live holdout

Five documents authored by fresh agents from the packed package and one image
each. No author opened the scene oracle, the reference HTML, the committed
documents, or another slug's directory. Isolation is self-reported: the agents
ran from an instruction, and read/write tools were not path-restricted.

## Method

Each run directory under `runs/<slug>/` held `.tmp/holdout/runs/<slug>/reference.webp`, `.tmp/holdout/runs/<slug>/run.json`,
`.tmp/holdout/runs/<slug>/render.mjs` (the package recorder), and an empty `.tmp/holdout/runs/<slug>/renders/author/`. The agent
read only the installed package at
`.tmp/holdout/node_modules/llm-arch-diagram` (README, skill, `dist` types) and
the image. Every submission went through the recorder, which ran the packed CLI
at `.tmp/holdout/node_modules/.bin/llm-arch-diagram`.

The package was packed from the tree at `894bd3d` before any oracle work
changed a file. The authoring surface is the one the previous run measured, so
the token cost below is a repeat of the same API, not a before/after of a new
one.

The five slugs were not used to tune the oracle or to build the position and
ablation prototypes. They were picked from the three reference tiers (no detail
body, one or two, three or more) before the authors ran.

## Result

Feature fidelity is `scripts/corpus-features.ts` scored against
`docs/corpus/scene/<slug>.json`, the same nine families as the 132-row report.
`fidelity.md` holds the family table.

| Slug | Tier (reference bodies) | Rounds | Render span | Pretty tokens | Feature F1 | checkDiagram | verifyHtml |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| gpt-2-xl-1-5b | 0 | 2 | 0.07 min | 461 | 83.0 | 0 | 0 |
| dory1-0-4b | 1 | 4 | 0.88 min | 525 | 78.4 | 0 | 0 |
| gemma-4-12b | 1 | 3 | 1.21 min | 510 | 94.7 | 0 | 0 |
| lfm3-1-7b | 3 | 2 | 0.41 min | 490 | 84.6 | 0 | 0 |
| mistral-large-4 | 2 | 2 | 5.87 min | 673 | 95.1 | 0 | 1 |

Mean F1 87.2. Four of five verify clean. The mean is not comparable with the
132-row 70.3: these are five small references, and a human-directed author
chooses the features a mechanical translator drops.

The render span is the first-to-last recorder `at` timestamp. It excludes the
thinking before the first submission, so it understates authoring minutes. The
scorecards in `runs/<slug>/scorecard.json` carry the round counts, diagnostics,
escape hatches and determinism; every run is deterministic and reports zero
authored geometry numbers.

## What the authors could not express

Every report names the same two limits.

- A plain feed-forward body (three linear boxes, no gate, no multiply) has no
  body kind. `swiglu` forces a gate box and a multiply the reference does not
  draw. `gpt-2-xl-1-5b` paid that cost.
- A callout or panel that is not in the eight note slots cannot be placed at the
  reference's angle. `lfm3-1-7b` moved a vocabulary callout to the right lane
  because `above-right` collided with the title; `gemma-4-12b` and
  `dory1-0-4b` report the same class of constraint.

`mistral-large-4` drew a routed badge whose text fell to 2.92:1 against an
accent palette of `#f27200`. `renderDiagram` accepts it; `verifyHtml` does not.
The CLI does not run `verify`, so a fresh author can ship a contrast failure
without seeing it.

## Reproduction

```sh
bun scripts/corpus-fidelity.ts \
  --documents docs/corpus/holdout-live/documents \
  --samples gpt-2-xl-1-5b,dory1-0-4b,gemma-4-12b,lfm3-1-7b,mistral-large-4 \
  --output docs/corpus/holdout-live/fidelity.json \
  --markdown docs/corpus/holdout-live/fidelity.md
bun scripts/authoring-scorecard.ts docs/corpus/holdout-live/runs/* --summary
```
