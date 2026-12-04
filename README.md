# atlas-diagram

Semantic LLM architecture diagrams. Describe the model with the
`atlas-diagram/2` scene API. The package owns placement, geometry checks, and
one standalone HTML file.

## Install

```sh
bun add atlas-diagram @astryxdesign/core @astryxdesign/theme-neutral
```

`@astryxdesign/core` and `@astryxdesign/theme-neutral` are required peers: the
default diagram theme resolves their tokens. `@astryxdesign/cli` 0.7.17 or
newer is optional and only serves the Astryx commands below.

## Author a document

```ts
import { writeFileSync } from 'node:fs';
import { br, checkDiagram, detail, diagram, em, note, operation, renderDiagram, residual, stack, swiglu } from 'atlas-diagram';

const doc = diagram({
  id: 'tiny-model',
  title: ['Tiny model'],
  palette: { title: '#0076ba', accent: '#0076ba', repeat: '#929292' },
  main: [
    stack({
      id: 'decoder',
      tier: 'outer',
      children: [
        operation({ id: 'output', role: 'output', label: ['Linear output layer'] }),
        stack({
          id: 'blocks',
          tier: 'repeat',
          repeat: { times: 4 },
          children: [
            residual({
              id: 'ffn-residual',
              children: [
                operation({ id: 'ffn', role: 'ffn', label: ['Feed forward'] }),
                operation({ id: 'norm-2', role: 'norm', label: ['RMSNorm 2'] }),
              ],
            }),
            residual({
              id: 'attention-residual',
              children: [
                operation({
                  id: 'attention',
                  role: 'attention',
                  label: ['Masked ', em('grouped-query'), br(), 'attention'],
                  side: { id: 'rope', label: ['RoPE'] },
                }),
                operation({ id: 'norm-1', role: 'norm', label: ['RMSNorm 1'] }),
              ],
            }),
          ],
        }),
        operation({ id: 'embedding', role: 'embedding', label: ['Token embedding layer'] }),
      ],
    }),
    operation({ id: 'text', role: 'io', label: ['Tokenized text'] }),
  ],
  details: [
    detail({
      id: 'ffn-detail',
      anchor: 'ffn',
      title: ['Feed forward'],
      tone: 'neutral',
      body: swiglu({
        id: 'swiglu',
        input: { id: 'swiglu-input', label: ['Linear layer'] },
        activation: { id: 'swiglu-activation', label: ['SiLU activation'] },
        gate: { id: 'swiglu-gate', label: ['Linear layer'] },
        output: { id: 'swiglu-output', label: ['Linear layer'] },
      }),
    }),
  ],
  notes: [
    note({ id: 'heads', anchor: 'attention', position: 'above-right', align: 'end', text: [em('32'), ' heads'] }),
    note({ id: 'context', anchor: 'blocks', position: 'left', text: ['Native context', br(), em('8,192'), ' tokens'] }),
    note({ id: 'hidden', anchor: 'ffn-detail', position: 'below', align: 'end', text: ['Hidden layer', br(), 'dimension of ', em('14,336')] }),
  ],
  entrance: ['Sample input text'],
});

const diagnostics = checkDiagram(doc);
if (diagnostics.length > 0) throw new Error(JSON.stringify(diagnostics, null, 2));
writeFileSync('tiny-model.html', renderDiagram(doc).html);
```

`diagram()` returns a `DiagramDoc`. `main` is the model column in visual order.
Every detail and note names its anchor by id. Every constructor and argument is
listed in the component reference:
`bunx astryx component DiagramComponents`.

### Palette

`palette` holds the three colours the document owns. `title` paints the title,
`accent` paints `em()` runs, accent detail borders, accent badges, and accent
wires, and `repeat` fills the repeat tier panel. An `em()` run changes colour
and inherits its font weight from the surrounding text. Ink, the outer grey,
the dark attention fill, and white text come from the validated Astryx theme.
A palette value is a six-digit hex colour.

### Roles and natural size

A role picks the row height, fill, type size, and minimum width from the role
table. The box measures its label and grows past that minimum. It never
stretches to the width of its parent.

| Role | Use |
| --- | --- |
| `io` | Token input or output. |
| `embedding` | Token embedding. |
| `norm` | Normalisation. |
| `attention` | Attention block. The box allows a second line. |
| `ffn` | Feed-forward block. |
| `moe` | MoE block. |
| `router` | Router inside a MoE detail. |
| `expert` | One expert inside a MoE detail. |
| `output` | Output projection. |
| `generic` | Any other operation. |
| `side` | The box attached by `operation.side`. |

A `stack` wraps its children. `tier: 'outer'` draws the theme grey panel, and
`tier: 'repeat'` draws the document repeat colour. `repeat: { times }` draws one
body with a brace and a count at its lower left. A `residual` derives its add
and bypass from the adjacent structure, so you write only the operations inside
it.

Every size follows the content. A stack wraps its children plus the tier inset.
A detail body is as wide as its parts, and a note is as wide as its longest
line. The canvas is 2000px wide and its height follows the content, with a
500px minimum. When supplying custom `Metrics`, give the ellipsis `dot` and
`gap`; the package derives the group width from those values.

### Detail bodies

```ts
detail({
  id: 'moe-detail',
  anchor: 'moe',
  title: ['MoE layer'],
  tone: 'accent',
  body: moe({
    id: 'moe-body',
    router: { id: 'moe-router', label: ['Router'] },
    shared: { id: 'shared-expert', label: ['Feed forward'], badge: '1' },
    routed: { id: 'routed-expert', label: ['Feed forward'], badge: '256' },
  }),
});
```

`detail.body` is `swiglu(...)` or `moe(...)`. Each part is `{ id, label }`, and
each MoE expert adds a `badge` string. A part id joins the document id
namespace, so it cannot repeat, and it becomes an anchor target. The body id is
declared too but is not an anchor.

`swiglu` stacks the output, the activation, and the input in the left
column, top to bottom. The gate sits to the right of the activation and feeds
a multiply, which feeds the activation. `moe` draws the router at the bottom, a shared and
a routed expert above it with badges on their lower right corners, an ellipsis
between the experts and the router, and an add at the top.

`detail.anchor` names a main-column node, a side box, another detail panel, or a
named part inside a detail. A detail cannot anchor itself, and a note is never
an anchor. The right band fills in array order, not in anchor order. Anchors
resolve after placement, so an anchor may name a part inside a detail declared
later. A SwiGLU panel that explains the shared expert sets
`anchor: 'shared-expert'`, matching the id on that expert.

### Notes

`note()` takes an anchor, a position, an optional align, and text, bullets, or
both. `text` and `bullets` are rich text, and `br()` breaks a line.

| Position | Placement |
| --- | --- |
| `left`, `right` | In the lane outside the panel that holds the anchor, starting below the anchor. |
| `above-left`, `below-left` | Against the anchor box, at its left edge. |
| `above`, `below` | Centred on the anchor by default. `align` moves it to the start, centre, or end edge. |
| `above-right`, `below-right` | Starting at the anchor right edge. `align: 'end'` right-aligns the note there. |

`align` does nothing for the left, right, above-left, and below-left positions.
A note measures its own lines, avoids earlier notes and painted boxes, and joins
the anchor with a leader that has no arrow. A note needs `text`, `bullets`, or
both.

### Ids

Every id shares one namespace across `main`, `details`, and `notes`. A duplicate
id is rejected at the path that made the second claim. An id starts with a
letter or digit and contains letters, digits, `.`, `_`, `:`, or `-`.

## CLI

```sh
atlas-diagram tiny-model.json tiny-model.html
cat tiny-model.json | atlas-diagram - - > tiny-model.html
atlas-diagram --help
```

The CLI reads one JSON document, parses it with `parseDiagram`, and renders it
with `renderDiagram`. With no output path, or `-`, the HTML goes to stdout. A
rejected document exits 1 and prints every diagnostic as
`atlas-diagram: <code> at <path>: <message>`. A usage error exits 2.
`JSON.stringify(doc)` writes a valid input. A minimal one:

```json
{
  "spec": "atlas-diagram/2",
  "id": "tiny",
  "title": ["Tiny"],
  "palette": { "title": "#0076ba", "accent": "#0076ba", "repeat": "#929292" },
  "main": [{ "kind": "operation", "id": "out", "role": "io", "label": ["Output"] }],
  "details": [],
  "notes": []
}
```

## Validation

Constructors and `parseDiagram` reject structural errors. `checkDiagram`
returns geometry diagnostics without throwing. `renderDiagram` rejects the same
geometry problems and throws a `DiagramError` that carries every diagnostic.

| Code | Meaning |
| --- | --- |
| `spec.unsupported` | `spec` is not `atlas-diagram/2`. |
| `field.invalid` | A field has the wrong type or value. |
| `field.missing` | A required field is absent, such as note text and bullets. |
| `enum.invalid` | A role, tier, tone, position, or align is outside its union. |
| `kind.invalid` | A node or body has an unknown `kind`. |
| `id.invalid` | An id is not a path-safe token. |
| `id.duplicate` | An id is already declared at another path. |
| `children.empty` | A list that needs one item is empty. |
| `repeat.invalid` | A repeat count is not an integer of at least 2. |
| `rich-text.invalid` | A run is not text, `{ em }`, or `{ br: true }`. |
| `anchor.unknown` | An anchor names no placed node. |
| `anchor.invalid` | A detail anchors itself. |
| `layout.overlap` | Two unrelated rectangles overlap. |
| `layout.outside-canvas` | A rectangle leaves the canvas. |
| `text.overflow` | A label needs more width or height than its box allows. |

Each diagnostic has a code and a document path. `layout.overlap` names the
rectangle and the one it crosses. `layout.outside-canvas` names the rectangle
and the canvas. `text.overflow` reports the measured width or height against the
limit. To repair an overflow, add `br()` at a phrase boundary or shorten the
label.

## Astryx

The package ships its Astryx integration, `components/DiagramComponents.doc.mjs`,
`docs/draw-llm-architecture.doc.mjs`, and `astryx.integration.mjs`, so an app
that installs the tarball can read both docs:

```sh
bunx astryx component DiagramComponents
bunx astryx docs draw-llm-architecture
```

With `@astryxdesign/cli` installed, `bunx astryx init --to skills` writes the
`draw-llm-architecture` Skill to `.agents/skills/draw-llm-architecture/SKILL.md`
and a `.claude/skills` copy, beside the `astryx-project` skill. The Skill is
generated from the doc, not maintained as a second copy. Plain
`bunx astryx init` names the skill in the AGENTS.md block instead.

## Verify

From a checkout:

```sh
bun install
bun run check
bun run consumer:check
bunx astryx integration verify
bun run visual:parity -- --output .pstack/atlas-visual-parity/final
bun run component:parity -- --output .pstack/atlas-component-fidelity/dpr1 --dpr 1
bun run component:parity -- --output .pstack/atlas-component-fidelity/dpr2 --dpr 2
```

`check` runs the strict typecheck, the measured font table, the tests, both
examples, and the golden bytes. `consumer:check` packs the package, installs the
tarball into `.tmp/consumer`, and uses only public entry points: plain Node
imports of the root and `atlas-diagram/components/DiagramComponents`, both
examples parsed with zero diagnostics and rendered twice to identical bytes
matching `examples/out`, the packed CLI matched byte for byte, both Astryx docs
read, the generated Skill asserted, and the packed README checked for the scene
API. It publishes nothing and replaces only that directory.

`bun run font:measure` remeasures the system font advances with ego-browser and
writes `scripts/system-font-advances.json`. `bun run text-width` regenerates
`src/text-width.ts` from that file, and `bun run text-width:check` fails when
the two differ.

`visual:parity` opens `reproduction/<slug>/workbuddy__hy4flash-free.html` and
`examples/out/<slug>.html` in ego-browser at 2600x2400 and device pixel ratio 1.
It crops each screenshot to its native canvas. The original image
`images/<slug>.webp` is resized to the reference canvas for `original.png`,
`side-by-side.png`, and `original-overlay.png`. Each sample directory also holds
`reference.png`, `current.png`, `current-repeat.png`, `overlay.png`, `diff.png`,
`geometry.json`, `geometry.md`, and `report.json`. `report.json` lists clipped
elements and the repeat-screenshot AE. SSIM distortion is auxiliary evidence and
cannot overrule a structural error.

By default it compares `llama-3-8b` and `deepseek-v3`. Pass
`--samples <slug,...>` for another set.

`component:parity` adds component crops, text Range bounds, SVG path and marker
measurements, and four minimal semantic fixtures. It matches reference and
current components independently, without scaling the diagram to hide local
size differences. It fails when a target is missing. Pixel metrics remain
auxiliary to geometry, style, and connection evidence.

## Limitations

- One main column with a right detail band. Notes sit around their anchors. No
  free placement or connector curves.
- A fixed 2000px canvas, no responsive reflow, no interactivity, and no export
  beyond the standalone HTML.
- Text widths come from a measured system font advance table. A glyph outside
  the table uses the fallback advance, so widths can drift. The table is
  measured on macOS with Chromium. On another platform, run `bun run
  font:measure` and `bun run text-width` to measure the resolved system font.
- The theme is Astryx tokens resolved at render time. Styling is limited to the
  palette, the role table, and `detail.tone`.
- `0.1.0`: the API is pre-1.0 and may change between minor versions.
