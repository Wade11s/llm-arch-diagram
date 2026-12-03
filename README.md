# atlas-diagram

Semantic LLM architecture diagrams. Describe the model — operations, stacks,
residuals, detail panels, notes — and the package owns placement, geometry
checks, and one standalone HTML file.

## Install

```sh
bun add atlas-diagram @astryxdesign/core @astryxdesign/theme-neutral
```

`@astryxdesign/core` and `@astryxdesign/theme-neutral` are required peers: the
default diagram theme resolves their tokens. `@astryxdesign/cli` 0.7.17 or
newer is optional and only serves the Astryx commands below.

## Use

```ts
import { writeFileSync } from 'node:fs';
import { checkDiagram, detail, diagram, em, note, operation, renderDiagram, residual, stack } from 'atlas-diagram';

const doc = diagram({
  id: 'tiny-model',
  title: ['Tiny model'],
  accent: 'blue',
  main: [
    stack({
      id: 'block',
      tone: 'neutral',
      repeat: { times: 4 },
      children: [
        residual({
          id: 'attention-residual',
          children: [
            operation({ id: 'attention', role: 'attention', label: ['Masked ', em('grouped-query'), ' attention'], tone: 'emphasis' }),
            operation({ id: 'norm-1', role: 'norm', label: ['RMSNorm'] }),
          ],
        }),
      ],
    }),
  ],
  details: [
    detail({
      id: 'attention-detail',
      anchor: 'attention',
      tone: 'accent',
      title: ['Attention'],
      body: stack({
        id: 'attention-body',
        tone: 'neutral',
        children: [
          operation({ id: 'qkv', role: 'attention', label: ['QKV projection'] }),
          operation({ id: 'softmax', role: 'generic', label: ['Softmax'] }),
        ],
      }),
    }),
  ],
  notes: [note({ id: 'heads', anchor: 'attention', place: 'left', text: [em('32'), ' heads'] })],
});

const diagnostics = checkDiagram(doc);
if (diagnostics.length > 0) throw new Error(JSON.stringify(diagnostics, null, 2));
writeFileSync('tiny-model.html', renderDiagram(doc).html);
```

`checkDiagram` returns diagnostics without throwing, each carrying a stable code
and a document path. `renderDiagram` throws when the layout would overlap, spill
text, or leave the canvas. Every constructor and argument is listed in the
component reference: `bunx astryx component DiagramComponents`.

## CLI

```sh
atlas-diagram tiny-model.json tiny-model.html   # JSON DiagramDoc in, HTML out
cat tiny-model.json | atlas-diagram - - > tiny-model.html
atlas-diagram --help
```

The CLI reads one `DiagramDoc` as JSON, parses it with `parseDiagram`, and
renders it with `renderDiagram`. A rejected document exits 1 and prints every
diagnostic as `atlas-diagram: <code> at <path>: <message>`. `JSON.stringify(doc)`
writes a valid input; a minimal one:

```json
{
  "spec": "atlas-diagram/1",
  "id": "tiny",
  "title": ["Tiny"],
  "accent": "blue",
  "main": [{ "kind": "operation", "id": "out", "role": "io", "label": ["Output"], "tone": "plain" }],
  "details": [],
  "notes": [],
  "overrides": {}
}
```

## Semantic ordering

`main` is the model column in visual order, top to bottom; a node's `children`
read as its internal order. Details are right-column panels in array order, each
`anchor` naming the main-column node or the other detail panel it explains. A
detail cannot anchor itself, and a note or a detail-body node is never an anchor
target. Notes take `left`, `right`, `detail`, or `footer`. A left or right note
needs an anchor; a detail note may omit one and then follows the detail panels
in the right column, which is reserved even when `details` is empty; a footer
note needs none. Note text is rich text, so `br()` breaks it across lines: a
note in the left or right lane gets 240px per line, and when `checkDiagram`
reports `text.overflow` the repair is a `br()` at a phrase boundary. `repeat`
draws one body with its count.

Ids are unique across `main`, `details`, and `notes`. The constructors and
`parseDiagram` reject a duplicate id or an anchor or override naming nothing, at
the document path that made the claim. Geometry follows this order, so
reordering is a semantic change and never needs coordinates.

`width` is an exact canvas width in pixels. Omit it and the canvas auto-sizes to
the content plus the margins, never narrower than the metrics minimum. A small
explicit width does not shrink or reflow the content: `checkDiagram` reports one
`layout.outside-canvas` diagnostic at `width` naming the requested and the
required width, and `renderDiagram` throws it. `overrides` exist for a
deliberate size or nudge exception, not for placement.

## Astryx

The package ships its Astryx integration — `components/DiagramComponents.doc.mjs`,
`docs/draw-llm-architecture.doc.mjs`, and `astryx.integration.mjs` — so an app
that installs the tarball can read both docs:

```sh
bunx astryx component DiagramComponents
bunx astryx docs draw-llm-architecture
```

With `@astryxdesign/cli` installed, `bunx astryx init --to skills` writes the
`draw-llm-architecture` Skill to `.agents/skills/draw-llm-architecture/SKILL.md`
and a `.claude/skills` copy, beside the `astryx-project` skill. Plain
`bunx astryx init` names the skill in the AGENTS.md block instead.

## Verify

From a checkout:

```sh
bun install
bun run check            # strict typecheck, text-width check, tests, examples, golden bytes
bun run consumer:check   # packs the tarball and exercises the installed package
bunx astryx integration verify
```

`consumer:check` packs the package, installs the tarball into `.tmp/consumer`,
and uses only public entry points: plain Node imports of the root and
`atlas-diagram/components/DiagramComponents`, both real examples parsed with zero
diagnostics and rendered twice to identical bytes matching `examples/out`, the
packed CLI matched byte for byte, both Astryx docs read, and the
`astryx init --to skills` Skill file asserted. It publishes nothing and replaces
only that directory.

## Limitations

- One main column with right-column detail panels and four note lanes. No
  free-form placement, connector curves, nested detail panels, or extra model
  columns.
- A fixed pixel canvas from the metrics: no responsive reflow, interactivity, or
  export beyond the standalone HTML.
- Text widths come from a generated Figtree advance table. Another font falls
  back to the table's fallback advance, so widths can drift.
- The theme is Astryx tokens resolved at render time. Per-node styling is limited
  to tones, `accent`, and the documented overrides.
- `0.1.0`: the API is pre-1.0 and may change between minor versions.
