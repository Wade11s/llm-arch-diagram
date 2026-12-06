# Scene constructors

All constructors come from `llm-arch-diagram`. Every label is a `RichText` array of strings, `em(text)` runs, and `br()` line breaks. Use [rich text](rich-text.md) for the two run builders.

```ts
import { diagram, operation, residual, stack, detail, note, swiglu, moe } from 'llm-arch-diagram';
```

## Rules

- Name what the model does with `operation`, `stack`, `residual`, and `detail`. The role and the measured label decide every size.
- Give the document, every node, and every detail part a stable id. Main nodes, stack panels, side boxes, detail panels, and detail parts can be anchors. Note ids and detail body ids are not anchors.
- Do not write a canvas width, a pixel position, HTML, or SVG. The scene API has no width, per-node tone, override, row, or operator escape hatch.

## diagram

Builds the DiagramDoc every other constructor feeds. It owns the title, palette, main column, details, notes, and optional entrance caption.

- `id`: `string` **(required)** - Stable document id.
- `title`: `RichText` **(required)** - Document title, mixed from text with em() and br().
- `palette`: `{title: string, accent: string, repeat: string}` **(required)** - The three document colours, where `title` paints the title, `accent` paints emphasis runs and accent details, and `repeat` fills the repeat tier panel. Ink, the outer grey, and white come from the package token table.
- `entrance`: `RichText` - Caption under the main column, such as the input prompt label.
- `main`: `NonEmpty<FlowNode>` **(required)** - The model column, in visual order from top to bottom.
- `details`: `readonly Detail[]` - Right-band detail panels, in visual order from top to bottom.
- `notes`: `readonly Note[]` - Notes placed around the node each one anchors.

## operation

One operation box in the model column. The role picks the natural width band, row height, fill, and type size from the role table. Detail bodies use the part inputs of `swiglu` and `moe` instead of accepting operation nodes.

- `id`: `string` **(required)** - Stable node id.
- `role`: `'io' | 'embedding' | 'norm' | 'attention' | 'ffn' | 'moe' | 'router' | 'expert' | 'output' | 'generic' | 'side'` **(required)** - What the operation does, where `router` and `expert` style the named parts of a MoE detail and `side` styles the box attached by `side`.
- `label`: `RichText` **(required)** - The visible label.
- `side`: `{id: string, label: RichText}` - A small box attached beside the operation, such as RoPE. Its id joins the document and can be anchored.

## residual

A residual branch. The layout derives the add and the bypass from the adjacent structure, so the author writes only the operations inside the branch.

- `id`: `string` **(required)** - Stable node id.
- `children`: `NonEmpty<Operation>` **(required)** - The operations inside the branch, in visual order.

## stack

A panel around a group of flow nodes. A repeated stack draws a brace, a count label, or both at its lower left.

- `id`: `string` **(required)** - Stable node id.
- `tier`: `'outer' | 'repeat'` **(required)** - The panel tier, `outer` for the grey panel and `repeat` for the document repeat colour.
- `repeat`: `Repeat` - Draw the shared repeat decoration. `brace` draws the measured brace and `label` draws rich text at the count position. At least one is required. The label is one line. It is not parsed, so a count of 1 or a prefix such as `×2` is legal.
- `children`: `NonEmpty<FlowNode>` **(required)** - The nodes inside the panel.

## detail

A right-band panel anchored to a placed node, with a SwiGLU or MoE body. Panels fill the band in declaration order, not in anchor order.

- `id`: `string` **(required)** - Stable node id.
- `anchor`: `string` **(required)** - Id of the most specific node the detail explains. Use a main operation, stack, side box, another detail panel, or a named part inside a detail. Do not use its own id, a note id, or a detail body id.
- `title`: `RichText` - Optional panel title.
- `tone`: `'neutral' | 'accent'` **(required)** - `neutral` draws the dotted detail fill and `accent` draws the accent border.
- `body`: `SwiGLU | MoE` **(required)** - What the panel draws, built with `swiglu` or `moe`.

## note

A short annotation placed around its anchor. The note measures its own text, avoids earlier notes and painted boxes, and joins the anchor with a leader that has no arrow.

- `id`: `string` **(required)** - Stable node id.
- `anchor`: `string` **(required)** - Id of the placed node the note points at.
- `position`: `'above-left' | 'above' | 'above-right' | 'left' | 'right' | 'below-left' | 'below' | 'below-right'` **(required)** - Where the note sits, either in the lane outside the panel that holds the anchor (`left` and `right`) or against the anchor box (the six `above` and `below` positions).
- `align`: `'start' | 'center' | 'end'` - Shifts an above or below note along the anchor edge, and right-aligns an `above-right` or `below-right` note when set to `end`. Ignored by left, right, above-left, and below-left.
- `text`: `RichText` - Note text with optional br() line breaks, used with or without bullets.
- `bullets`: `NonEmpty<RichText>` - Short lines under the text, each measured and drawn on its own line.

## swiglu

A SwiGLU detail body. Input enters from the bottom, the activation and gate branches meet at a multiply, and the output leaves at the top.

- `id`: `string` **(required)** - Stable body id. It is declared, but it is not an anchor.
- `input`: `{id: string, label: RichText}` **(required)** - The input box at the bottom of the left column.
- `activation`: `{id: string, label: RichText}` **(required)** - The activation box above the input.
- `gate`: `{id: string, label: RichText}` **(required)** - The gate box on the right, which feeds the multiply.
- `output`: `{id: string, label: RichText}` **(required)** - The output box at the top of the left column.

## moe

A Mixture-of-Experts detail body. The router at the bottom fans up into a shared expert and a routed expert, both feed an add above, and badges show the routing counts.

- `id`: `string` **(required)** - Stable body id. It is declared, but it is not an anchor.
- `router`: `{id: string, label: RichText}` **(required)** - The router box below the experts.
- `shared`: `{id: string, label: RichText, badge: string}` **(required)** - The shared expert and its badge.
- `routed`: `{id: string, label: RichText, badge: string}` **(required)** - The routed expert and its badge.
