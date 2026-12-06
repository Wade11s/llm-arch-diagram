# Corpus capability ledger

The goal is a mechanical proof that the reference corpus is reproducible with one
document model, `llm-arch-diagram/2`, without inventing a component per reference.
This ledger is the proof. It has one row per reference, a measured gap family per
row, and a component budget for the families that need a new construct.

## Method

Every slug in `docs/corpus/census.json` gets exactly one verdict, `expressible`,
`syntax-gap`, `layout-gap`, or `authoring-ergonomics-gap`. A gap is recorded only
when three things can be named. The census feature key that fires, the reference
HTML that shows the feature, and the library symbol or README clause that cannot
reach it. A row with no such evidence is `expressible`, and its evidence lists the
constructor that covers every census key it carries.

The census carries the branch, paint, and detail title fields, so the wire and
colour claims are read from the measured per-row numbers rather than from a path
count. Two one-off label passes over the same reference HTMLs supplied the
families the census does not key, one for panels and dashed frames and one for
side labels, and a text check found the hyper-connection panel. Those passes are
not committed scripts, so the ledger is a committed analysis, not a generated
artifact. `bun run corpus:ledger:check` validates its row count, verdict totals,
proposal budget, and every cited reference path. Each measured claim names the
rect it found, so a reader can check it against the reference file. The panel,
column and body coordinates for seven slugs were also read off the rendered
`.pstack/corpus-noise-floor/<slug>/reference.png` before they were trusted.

Four census keys are declared covered rather than used as gap triggers, and
`docs/corpus/ledger.json` lists them under `coveredKeys` with their counts. The
biggest is `skip-wire`. It fires on 70 rows, but a reference can draw its residual
add as an SVG circle plus two lines, which `residuals` never counts, so the
residual bypass then reads as a surplus skip. `deepseek-v4-pro` shows the failure
plainly. It draws two residual adds, the census records `residuals=0`, and its
`skip-wire` count is 22. Every surplus long path in the sampled references is a
residual bypass, a side arrow, a detail leader, or an arrow inside a body panel,
so the derived wire set covers it. `fan-out` is covered the same way, by the MoE
router, the residual tap, the side arrow and the detail leader. `detailTitles`
maps to `detail.title`, which the model already has.

Pixel parity is out of scope. `docs/corpus/noise-floor.json` sets the bar for any
later reproduction, median SSIM 0.7865 against the resized original, minimum 0.6951.
A row marked `expressible` says a document can be authored, not that its render
matches.

## Totals

| Verdict | Rows |
| --- | --- |
| expressible | 57 |
| syntax-gap | 74 |
| layout-gap | 1 |
| authoring-ergonomics-gap | 0 |

No row is an authoring-ergonomics gap. Every expressible scene is a bounded list
of ids and one constructor call per part, so authoring cost stays linear in the
number of parts. The known disproportion cases are placement problems, and they
are recorded as `layout-gap`.

## Gap families

| Gap id | Kind | Census key | Slugs | Proposal |
| --- | --- | --- | --- | --- |
| side.multiple | syntax-gap | side-input | 31 | P5 |
| body.attention | syntax-gap | detail:attention | 29 | P1 |
| paint.fill | syntax-gap | colourful-fill | 16 | P8 |
| body.linear-attention | syntax-gap | detail:linear-attention | 11 | P1 |
| body.hyper | syntax-gap | detailTitles | 9 | P3 |
| panel.dash | syntax-gap | panel-depth:3 | 9 | P6 |
| body.mamba | syntax-gap | detail:mamba | 8 | P2 |
| column.second | syntax-gap | parallel-row | 8 | P7 |
| moe.arity | syntax-gap | moe | 4 | P4 |
| note.beside | layout-gap | note-lane:detail | 4 | P9 |
| panel.title | syntax-gap | panel-depth:3 | 3 | P6 |
| body.conv | syntax-gap | detail:conv | 1 | P1 |
| side.sum | syntax-gap | plus.other | 1 | P5 |
| detail.band-left | layout-gap | detail:swiglu | 1 | none |

`side.multiple` and `body.attention` still carry the most rows, 60 of the 135 gap
instances. The census revision moved three families. `body.hyper` is new at 9 rows
because the branch and detail title fields made the hyper-connection panel
measurable. `paint.fill` is new at 16 rows because `colourful-fill` keys a per-node
fill the role table cannot name. `column.second` grew from 6 to 8 because
`parallel-row` now carries `nemotron-3-ultra-550b-a55b` and
`qwen3-8-flash-next-125b-a6b`, which the old path count could not point at.

The one layout family with no proposal is `detail.band-left`. It is a single slug,
`grok-2-5-270b`, so it fails the three slug budget and stays a known exclusion.

## Covered keys

| Key | Rows | Covered by |
| --- | --- | --- |
| cross-row | 110 | the long marker paths at or below the skip-wire threshold, read as derived wires |
| skip-wire | 70 | residual bypass, side arrow, detail leader, note leader, body arrow |
| fan-out | 45 | MoE router, residual tap, side arrow, detail leader |
| detailTitles | 121 | `detail.title` |

## Component budget

| Proposal | Kind | Requesters | Covers |
| --- | --- | --- | --- |
| P1 body.lanes | detail-body | 31 | attention, linear-attention, conv |
| P2 body.sequence | detail-body | 8 | mamba |
| P3 body.streams | detail-body | 9 | hyper-connection body with four parallel rails |
| P4 moe.experts | detail-body-field | 4 | expert rows beyond one shared and one routed |
| P5 side.list | operation-field | 31 | two or more side boxes, and the add that joins them |
| P6 panel.group | stack-field | 9 | dashed and titled group panels |
| P7 column.second | node-kind | 8 | a second column of repeat groups or parallel boxes |
| P8 palette.roleFills | palette-field | 16 | one category colour per role |
| P9 note.beside | note-position | 4 | a label beside its part inside a panel |

Each proposal in `docs/corpus/ledger.json` lists its exact slugs and at least
three rejected alternatives. The alternatives name what was considered and why it
fails, such as a raw hex per node that breaks the rule the author never writes a
colour, or a free subtree body that would move geometry outside the checks.

P1 is the smallest generalisation the shared evidence supports. Thirty one
requests collapse into one body of named lanes with a join row, one gate part, and
one output part. P3 keeps the four-rail hyper body out of P1 because the rails stay
separate and join twice. P2 keeps the single-lane mamba body out of P1 rather than
widening P1 until it means anything.

## Five slugs with the most gaps

| Slug | Gaps | Gap ids |
| --- | --- | --- |
| nemotron-3-super-120b-a12b | 6 | body.attention, body.mamba, moe.arity, panel.dash, column.second, paint.fill |
| kimi-k3 | 5 | body.attention, panel.dash, panel.title, note.beside, paint.fill |
| kimi-k3-1-pro | 5 | body.attention, panel.dash, panel.title, note.beside, paint.fill |
| nemotron-3-5-lightning-30b-a3b | 5 | body.attention, body.mamba, panel.dash, column.second, paint.fill |
| nemotron-3-nano-4b | 5 | body.attention, body.mamba, panel.dash, column.second, paint.fill |

Six slugs tie at five gaps. The table takes the first four alphabetically after
the leader, `kimi-k3`, `kimi-k3-1-pro`, `nemotron-3-5-lightning-30b-a3b`, and
`nemotron-3-nano-4b`. The other two are `nemotron-3-ultra-550b-a55b` and
`soofi-s-30b-a3b`. Two more, `btl-3-27b` and `nemotron-3-nano-30b-a3b`, sit at
four.

## What the ledger says about the model

Fifty seven of 132 references need no new construct. The remaining 75 share 14 gap
families. Thirteen of the fourteen carry a proposal, and every proposal has at
least four requesting slugs. The model is one column, one right detail band, two
detail bodies, and derived wires, and that covers the dense and MoE mainstream of
the corpus. What it misses is concentrated in five places. Attention, mixer and
hyper-connection bodies that are not SwiGLU or MoE. A second side box on the
attention node. Group panels that need a dashed border and a title. A per-node
category colour. And a second column of repeat groups or parallel boxes beside the
main one.

## Unverified

- The census body keys fire on keywords, so a hand-built body with other labels is
  classed `detail:none`. Those rows were read as a SwiGLU shape, and the reading is
  named in each row's evidence. Seven `detail:none` rows resolve to a gated body and
  the constructor is `swiglu`. One of them, `gemma-3-270m`, was read off the rendered
  PNG, and the six gemma rows share one body drawing.
- `body.hyper` rests on the reference panel for all nine rows. Three carry the
  title in `detailTitles`, `deepseek-v4-pro`, `tencent-hy4-770b-a49b`, and
  `tencent-hy4-preview-770b-a49b`. Two more were read off the PNG,
  `deepseek-v4-1-flash` and `deepseek-v4-pro`. `ernie-5-5-flash-base` carries no
  census key or title for the panel, only the mHC part labels in the HTML, and it
  is the weakest row in the family.
- `paint.fill` keeps 16 of the 18 `colourful-fill` rows. The two left out,
  `lfm2-5-350m` and `nemotron-3-5-super-vl-120b-a12b`, carry only near-white tints
  between chroma 13 and 14, which read as the role table's plain and muted fills.
  Every kept row has at least one fill above chroma 40.
- `side.multiple` comes from a label pass over boxed text, not from the census. One
  candidate, `kimi-k3`, was dropped after reading the reference, where `QK-Norm` is
  a body label rather than a side box. Three of the 31 remaining slugs were read
  off the rendered PNG, `gemma-3-270m`, `minimax-m2-230b`, and `qwen3-8b`, and four
  more were checked in the HTML by their box elements. The rest stand on the same
  template and the label pass.
- `column.second` is read off the PNG for four of eight slugs. The other four are
  the same drawing template with a measured column frame, and `parallel-row` backs
  two of them.
- `panel.dash` and `panel.title` coordinates came from the rect pass. Four of nine
  were also seen on the PNG.
- `skip-wire`, `fan-out`, and `cross-row` are declared covered on the strength of
  the reference paths in the sample. If a later corpus draws a lateral wire between
  two non-adjacent main nodes with no add, this declaration is the line to revisit.
- Wire parity beyond the fourteen sampled references is inferred from the derived
  wire set. No sampled reference draws a lateral main-column wire outside it.
- Border width, radius, and font size stay out of the ledger. They are document
  level tokens and are parity work for `bun run style:check`.
