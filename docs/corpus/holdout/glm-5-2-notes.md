# glm-5-2 holdout notes

Reference: `images/glm-5-2.webp`. Authored from `README.md`,
`skills/draw-llm-architecture/` (SKILL and references), `src/index.ts`, and
`src/model.ts` only. Palette sampled from the image: accent `#1e8bfe`, repeat
`#2b8adc`.

The document transcribes the title, the outer `model` panel, the repeat `layers`
panel with brace and count, the two residual branches, the RoPE side input, the
SwiGLU and MoE detail panels, the entrance, and six annotations. The list below
records what the reference draws that the API could not say as written, each
named by the symbol that blocks it.

## Two details on one main-column node: `Detail.anchor`

The reference ties both detail panels to the same MoE block. A second detail on
one anchor redeclares that anchor's detail port:

```
port.duplicate@main[0].children[2].children[0].children[0] :: port detail.out.right is declared twice for moe
```

No key on `Detail` moves or suppresses that port, so the reference's pair is
unrepresentable. `ffn-detail` anchors `shared-expert` instead, the pattern the
README documents for a SwiGLU panel. Its leader now ends inside the MoE panel,
where the reference's ends on the MoE box in the main column.

## A note to the left of a side box: `Side` (`operation.side`)

`note-native-context` points at the lower left of the `Partial RoPE` box. The
side box's note port faces right, into the attention it feeds, so a `left` note
arrives against it:

```
connection.direction@notes[2].from :: from route does not follow the port right direction
connection.direction@notes[2].to :: to route does not follow the port left direction
```

`position: 'below-left'` verifies but drops the note into the footer lane at
y=1999, nowhere near the box. The note anchors `attn` with `left`, which keeps
it in the same lane but ends the leader on the attention box.

## A below note at its panel's start edge: `Note.align`

The expert-size note sits between the two detail panels, flush with the MoE
panel's left edge. That is unreachable twice over.

`align: 'start'` under `ffn-detail` crosses the panel's own leader:

```
connection.crossing@details[1].body.shared :: detail route crosses note note-expert-size
```

`moe-detail` with `above` and `align: 'start'` verifies but is pushed to the
header lane at y=0, because the gap between detail panels (`gaps.detail`, 60)
is shorter than the three-line note (124). The file uses `ffn-detail` with
`below` and `align: 'end'`, which verifies and keeps the note between the
panels, but right-aligns it where the reference is left-aligned.

## A note whose leader starts on a body part: `note.anchor`

The reference's leader for the expert-size note starts on the SwiGLU body's
input `Linear layer`. Anchoring a note to `ffn-in` with `below` puts the note
outside the panel and routes its leader through the body:

```
connection.crossing@notes[1] :: note route crosses decoration shared-expert#badge
connection.crossing@notes[1] :: note route crosses flow route at details[1].body.router
connection.crossing@notes[1] :: note route crosses flow route at details[1].body.shared
connection.crossing@notes[1] :: note route crosses note note-resource
connection.crossing@notes[1] :: note route crosses operation shared-expert
```

The note anchors the panel instead. A part is only a usable note anchor when the
note can land inside that panel.

## Two emphasis colours: `Palette` and `em()`

The reference uses blue for the note payloads and a second warm colour for
`latent`, `Sparse`, and `IndexShare` inside the dark attention box. `Palette`
has one accent, and `em()` resolves to it everywhere. No single accent clears
3:1 against both white notes and the `#5E5E5E` attention fill: white needs
relative luminance at most 0.30, the dark fill needs at least 0.44. The em runs
stay, so the transcript keeps the emphasis and loses the colour. `verifyHtml`
checks `text.emphasis` only on `note` and `text` parts, so this costs no
diagnostic.

## The repeat count key the skill promises: `Stack.repeat`

`skills/draw-llm-architecture/SKILL.md` step 1 says "Set `repeat.times` when one
panel represents repeated blocks". `Repeat` has `brace` and `label` only:

```
repeat.invalid@main[0].repeat :: repeat needs a brace, a label, or both
```

The count is written as `label: [em('78 ×')]`. The `em` is what reaches the
accent; the count's own tone is `ink` (`src/composites/stack.ts`), and the
reference paints it blue.

## The SwiGLU multiply target: `swiglu()`

The reference puts the multiply on the activation-to-output path and feeds it
from the gate. `swiglu()` fixes the opposite wiring, `multiply -> activation`
(placed flows `ffn-body#multiply -> ffn-act`, `ffn-act -> ffn-out`). The body
has no port or order option, so the panel reads as a SwiGLU module with one
arrow in a different place.

## The repeat fill: `Palette.repeat`

The reference's repeat panel is a vertical gradient, `#0163C4` at the top to
`#4FB8FA` at the bottom, sampled from the image. `Palette.repeat` is one
six-digit hex, so the document carries the middle value.

## Expressed as designed

- `residual` derived the add and the bypass for both branches; the attention
  branch is a one-operation residual, and the MoE branch lists its operations in
  visual order, `MoE` above `RMSNorm 2`.
- `stack` with `tier: 'outer'` and `tier: 'repeat'` gave the two panels, and
  `repeat: { brace, label }` gave the brace and the `78 ×` count at the lower
  left.
- The six-line attention label measured inside the `attention` role with no
  `text.overflow`, and `side` attached `Partial RoPE` to its left with a flow
  arrow.
- `moe` drew the router, the shared and routed experts, the ellipsis, the add,
  and the `1` and `256` badges; neither detail needed geometry.
