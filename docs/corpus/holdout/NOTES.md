# Holdout reproduction notes

Five documents authored from the reference images and the installed documentation
only. Each file here parses, checks, renders, and verifies with no diagnostic.
The gaps below are structures the image shows and the scene API cannot express,
with the symbol that blocked the transcription and the closest structure used
instead.

## Shared: detail bodies

The reference pages explain attention with a fan-in panel: Q/K/V projections,
norms, a low-rank latent, a gated rule, then one output projection. `DetailBody`
is `SwiGLU | MoE`, so none of those panels is expressible.

- `DetailBody` (and the `swiglu` / `moe` constructors) blocked the MLA, KDA, GQA,
  DeltaNet, DSA and mLSTM panels. Each became a `swiglu` body: input = the entry
  `Linear`, activation = the named attention rule, gate = the named gate
  (Sigmoid Gate, SiLU Gate, Indexer, iHC Write), output = the exit `Linear`.
- The `hy4` DSA panel is a 6x6 attention-pattern matrix with row and column
  labels and a highlighted cell. `DetailBody` has no table or grid body.
- The `hy4` iHC panel is a horizontal Read -> Sublayer -> Write chain with
  per-branch fan-out. `swiglu` forces the gate/multiply topology, so `iHC Write`
  became the gate and the fan-out is carried by a note.
- The inner accent box in each panel (pink in `kimi-k3`, pale yellow elsewhere)
  is a `swiglu` activation part. `SwiGLUPart` has no tone, so it draws like the
  other parts.

## Shared: side inputs

`operation.side` holds one optional `Side`, and its label is measured in one
text row.

- `laguna-s-2-1` attaches `QK-Norm` and a two-line `Partial RoPE (global) /
  Full RoPE (local)` box. Two `Side` boxes per operation are not expressible;
  a two-line side label overflows the row (`text.overflow`, 68px needed against
  55px). `QK-Norm` is the kept side, the RoPE box is not drawn.
- `qwen3-6-35b-a3b` and `tencent-hy4-770b-a49b` attach a two-line RoPE box.
  Both keep a one-line `Partial RoPE`.

## Shared: residual sublayers

The reference draws each pre-norm sublayer as a dashed accent panel around the
norm and the operation, with the bypass outside it.

- `Residual.children` is `NonEmpty<Operation>`, so no `stack` can wrap the
  operations inside a residual, and `StackTier` is `'outer' | 'repeat'`, so a
  dashed accent sublayer panel has no tier. The sublayer panel is not drawn.
- `Operation` has no tone field, so the pink `Final Block AttnRes`, `Embedding`
  and `Earlier block summaries` boxes in `kimi-k3` draw in the normal role fill.

## kimi-k3

- `Depth sources` is a bordered panel left of the column with two boxes that
  feed several points. `stack` only nests inside `main`, `detail` only fills the
  right band, and `Side` is one small box on one operation. It became a `note`
  with two bullets anchored above-left of `Final Block AttnRes`.
- `Current group sum` and `Updated group sum` label the derived add of each
  sublayer. The add is not an anchor (`note` anchors name authored nodes, not
  `residual#plus`), and `note.position` has no in-panel slot, so both labels are
  omitted.
- The `3:1 Ratio` list is a `note` below the KDA detail. Its rules and the
  monospaced type are not expressible (`note` has no rule or font field).

## laguna-s-2-1

- `Input expert size` and `Intermediate projection size` sit in the 60px gap
  between the two band panels. A three-line `note` there crosses the second
  panel's body, so both moved below the `MoE layer` panel, still in band order.

## qwen3-6-35b-a3b

- The repeat decoration stacks `40 ×` over `Layers`. `stack.repeat.label` is
  measured at one count row (53px, `text.overflow` when broken), so the label
  carries `40 ×` and `Layers` became a `note`.
- `Vocabulary size of 248k` sits above the first band panel. `note.position:
  'right'` and `'above-right'` on `out` cross the detail route or the title, so
  the note anchors `gqa-detail` at `'above'`, matching the image's leader.

## tencent-hy4-770b-a49b

- Each sublayer holds four operations: `iHC Read`, `RMSNorm`, the attention or
  MoE, `iHC Write`. With all eight in the repeat panel, no anchor for the second
  detail panel is clean: `detail.anchor` routes a straight detail wire from the
  anchor to the panel, `connection.crossing` fires for every node below the
  first band slot, and `stack` exposes one detail port (`port.duplicate`). The
  closest expressible column keeps the two-operation pre-norm sublayer and moves
  `iHC Read` / `iHC Write` into the `ihc-detail` body parts.
- `5-layer DFLy2 drafter (3.3B) for speculative decoding` is a caption between
  the title and the column. `diagram.entrance` sits below the column, and
  `note.position: 'above'` on `out` overlaps `diagram.title` (105px title plus a
  note gap leaves no header lane). The caption is omitted.

## Shared: two detail panels

In `kimi-k3`, `qwen3-6-35b-a3b`, `laguna-s-2-1` and `tencent-hy4-770b-a49b` both
band panels explain the same node in the image. `detail.anchor` accepts that,
but the wire from the lower anchor to the upper panel crosses the lower panel's
title, the flow route, or the derived add (`connection.crossing`), and `stack`
exposes one detail port (`port.duplicate`). Each document splits the pair: one
panel anchors `layers`, the other anchors the node it explains.
