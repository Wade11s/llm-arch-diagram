# llm-arch-diagram

Semantic LLM architecture diagrams. Describe the model with the
`llm-arch-diagram/2` scene API. The package owns placement, geometry checks, and
one standalone HTML file.

The design history is in [`docs/adr/`](docs/adr/). This README is the current
contract.

## Install

```sh
bun add llm-arch-diagram
```

The package has no runtime dependency.

## Author a document

Use the semantic constructors to describe the model in visual order. The complete
executable example is `examples/tiny-model.mjs`. It is included in the package.

Run the installed example with:

```sh
node node_modules/llm-arch-diagram/examples/tiny-model.mjs .atlas/tiny
```

It writes `.atlas/tiny/tiny-model.json` and `.atlas/tiny/tiny-model.html` after
`checkDiagram` returns no diagnostics. Every constructor and argument is listed
in `skills/draw-llm-architecture/references/constructors.md`, and `em(text)` and
`br()` in `skills/draw-llm-architecture/references/rich-text.md`. Both ship in
the package.

`diagram()` returns a `DiagramDoc`. `main` is the model column in visual order.
Every detail and note names its anchor by id.

### Palette

`palette` holds the three colours the document owns. `title` paints the title,
`accent` paints `em()` runs, accent detail borders, accent badges, and accent
wires, and `repeat` fills the repeat tier panel. An `em()` run changes colour
and inherits its font weight from the surrounding text. Ink, the outer grey,
the dark attention fill, and white text come from the package token table.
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

A `stack` wraps its children. `tier: 'outer'` draws the grey panel, and
`tier: 'repeat'` draws the document repeat colour. `repeat: { brace, label }`
draws the shared repeat decoration at the panel lower left. `brace: true` draws
the measured brace, and `label` draws one line of rich text at the count position.
Give at least one. The label is not parsed, so `1 ×` and `×2` are legal. A `residual`
derives its add and bypass from the adjacent structure, so you write only the
operations inside it.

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
llm-arch-diagram tiny-model.json tiny-model.html
cat tiny-model.json | llm-arch-diagram - - > tiny-model.html
llm-arch-diagram verify tiny-model.html
llm-arch-diagram --help
```

The CLI reads one JSON document, parses it with `parseDiagram`, and renders it
with `renderDiagram`. With no output path, or `-`, the HTML goes to stdout. A
rejected document exits 1 and prints every diagnostic as
`llm-arch-diagram: <code> at <path>: <message>`. A usage error exits 2.
`JSON.stringify(doc)` writes a valid input. A minimal one:

```json
{
  "spec": "llm-arch-diagram/2",
  "id": "tiny",
  "title": ["Tiny"],
  "palette": { "title": "#0076ba", "accent": "#0076ba", "repeat": "#929292" },
  "main": [{ "kind": "operation", "id": "out", "role": "io", "label": ["Output"] }],
  "details": [],
  "notes": []
}
```

### verify

```sh
llm-arch-diagram verify tiny-model.html
```

`verify` reads one rendered HTML file, reconstructs the placed diagram from the
package's own markup, and runs `checkPlaced` plus the relationships a single
artifact can prove: paint order, one wrapper around rich runs, emphasis colour,
badge clearance, dashed leaders, text contrast, and note bands. It exits 0 when
there is no finding, 1 when there is at least one, and 2 on a usage error. Each
finding prints as `llm-arch-diagram: <code> at <path>: <message>`, where the path
is a data-key or a wire selector.

It measures text with the package advance table. It cannot rasterise the page's
fonts, read a reference image, or know where a browser put a glyph, so
`bun run browser:contract` remains the pixel-level gate.

## Authoring scorecard

An authoring run is a directory with `run.json` and a `renders/<phase>/` tree.
`run.json` carries the run schema, the model, the variant id and its source
(`document` or `script`), the agent, and the skill. Under `renders/<phase>/`,
`NNN.json` is a submitted document, `NNN.log` is the recorder log, and
`NNN.html` is the accepted render. `phase` is `author` or `edit`, and `NNN`
counts from `001` inside each phase.

Copy `scripts/authoring-recorder.mjs` into the authoring working directory as
`render.mjs`. It reads the phase from a `.phase` file in that directory
(missing means `author`), copies the submission, runs
`node_modules/.bin/llm-arch-diagram` (or `LLM_ARCH_CLI`), passes the CLI output
through, and exits with the CLI exit code. A rejected submission is recorded
too.

`node render.mjs doc.json out.html` records one round. Score a run directory:

```sh
bun scripts/authoring-scorecard.ts <run-dir> --summary
```

The scorecard re-derives diagnostics through the package API, so a log that
disagrees is reported instead of trusted. It writes `scorecard.json` with the
rounds, diagnostics, authored geometry numbers, escape hatches, determinism,
the final state, and the edit result, and lists every metric the directory
cannot support. `rounds.recorded` counts author rounds and `edit.rounds` counts
edit rounds, so a round count never mixes the two phases. Recorded rounds see
only what went through the recorder; an author that checks through the library
before rendering leaves no record, and the transcript counts close that gap. When
the run directory holds a `transcript.json` with `invocationCount`,
`withDiagnostics`, `firstCleanInvocation`, and `exampleRuns`, the scorecard
reports it beside the recorded rounds as inferred, including the invocations
that failed without a diagnostic and the ones whose outcome could not be read.
A script run leaves diagnostics, log mismatches, escape hatches and determinism
unmeasured rather than zero. `--api <module>` points it at another module
exporting `parseDiagram`, `checkDiagram`, and `renderDiagram`; an escape hatch
is then a key that module drops or rejects,
so a prototype's own fields are not counted against it; a rejected document
falls back to the `/2` key list plus every key that module kept elsewhere in the
same run. The edit verdict reads
the first edit render: `survived` means one label changed and that render was
clean before any repair, and `lastZero` records whether the last edit render
was clean. With several run directories it prints one comparison table.

## Validation

Constructors and `parseDiagram` reject structural errors. `checkDiagram`
returns geometry diagnostics without throwing. `renderDiagram` rejects the same
geometry problems and throws a `DiagramError` that carries every diagnostic.
`verifyHtml` checks an already rendered file and reports the six codes marked
`verify` below in addition to the geometry codes.

| Code | Meaning |
| --- | --- |
| `spec.unsupported` | `spec` is not `llm-arch-diagram/2`. |
| `field.invalid` | A field has the wrong type or value. |
| `field.missing` | A required field is absent, such as note text and bullets. |
| `enum.invalid` | A role, tier, tone, position, or align is outside its union. |
| `kind.invalid` | A node or body has an unknown `kind`. |
| `id.invalid` | An id is not a path-safe token. |
| `id.duplicate` | An id is already declared at another path. |
| `children.empty` | A list that needs one item is empty. |
| `repeat.invalid` | A repeat object carries neither a brace nor a label. |
| `rich-text.invalid` | A run is not text, `{ em }`, or `{ br: true }`. |
| `anchor.unknown` | An anchor names no placed node. |
| `anchor.invalid` | A detail anchors itself. |
| `geometry.invalid` | A coordinate, size, transform, or derived anchor is non-finite, illegal, or inconsistent. |
| `port.unknown` | A connection names no declared owner and port. |
| `port.duplicate` | One owner declares the same port name twice. |
| `port.invalid` | A port kind, direction, forwarding, or input/output role is illegal. |
| `connection.unresolved` | A connection has no resolved wire or lacks `PortRef` metadata. |
| `connection.endpoint` | A path endpoint, route point, or finite coordinate differs from its resolved port. |
| `connection.direction` | A route enters or leaves against the declared port direction. |
| `connection.marker` | A marker is forbidden, detached, or inconsistent with the path tangent. |
| `connection.crossing` | A route crosses a solid component or another route without a declared sharing exception. |
| `layout.overlap` | Two unrelated paint bounds overlap. |
| `layout.outside-canvas` | A node, route point, or connection paint bounds leaves the canvas. |
| `text.overflow` | A label needs more width or height than its box allows. |
| `text.measurement-stale` | A placed text measurement no longer matches its runs, style, or line height. |
| `paint.order` | `verify`: a wire is painted under an opaque box or panel. |
| `runs.layout` | `verify`: rich runs are direct children of a flex node instead of one inline wrapper. |
| `text.emphasis` | `verify`: an emphasized run in a note or text does not resolve to the document accent. |
| `badge.overlap` | `verify`: a badge covers the measured label box of its owner. |
| `text.contrast` | `verify`: text contrast against its background is below `MIN_TEXT_CONTRAST`. |
| `relation.band` | `verify`: a note sits in the footer or header lane while its leader ends in the detail band. |

Each diagnostic has a code and a document path. The exported `DIAGNOSTIC_CODES`
array lists the exact runtime codes. `layout.overlap` names the
rectangle and the one it crosses. `layout.outside-canvas` names the rectangle
and the canvas. `text.overflow` reports the measured width or height against the
limit. To repair an overflow, add `br()` at a phrase boundary or shorten the
label.

## Skill

The package ships the `draw-llm-architecture` skill at
`skills/draw-llm-architecture/`. An agent installs it with the Vercel skills CLI,
either from the repository or from the installed package:

```sh
bunx skills add Wade11s/llm-arch-diagram --skill draw-llm-architecture
```

or, for a project that already depends on the package, by naming it in
`package.json` and syncing:

```json
{ "skills": ["npm:llm-arch-diagram"] }
```

```sh
bunx skills sync -y
```

The skill's `references/constructors.md`, `references/rich-text.md`, and
`references/style.md` are generated from the JSDoc on `src/author.ts` by
`bun run skill:build`. `bun run skill:check` fails when the committed reference
disagrees with the source, and it runs inside `bun run typecheck`. The package
needs no `@astryxdesign` package.

`references/style.md` carries the measured visual language of the reference
diagrams, and every number in it resolves to `scripts/style-measurements.json`
or to `DEFAULT_METRICS` and `DEFAULT_TOKENS`. `bun run style:measure` rewrites
that table from the evidence corpus (`--corpus <dir>` or `LLM_ARCH_CORPUS`);
`bun run style:check` fails when a number in the reference resolves to neither
source. It reads the committed table, so it needs no corpus, and it also runs
inside `bun run skill:check`.

## Verify

From a checkout:

```sh
bun install
bun run check
bun run consumer:check
bun run visual:parity -- --output .pstack/atlas-visual-parity/final
bun run component:parity -- --output .pstack/atlas-component-fidelity/dpr1 --dpr 1
bun run component:parity -- --output .pstack/atlas-component-fidelity/dpr2 --dpr 2
bun run evidence:contract -- --output .pstack/atlas-contract-evidence/final
bun run browser:contract -- --output .pstack/atlas-contract-browser/final
```

`check` runs nine gates: the strict typecheck (which includes the skill drift
check), the documentation check, the measured font table, the brace fixture, the
Python environment, the corpus check, the tests, both examples, and the golden
bytes. `consumer:check` packs the package, installs the
tarball into `.tmp/consumer` with no other dependency,
and uses only public entry points: plain Node
imports of the root and `llm-arch-diagram/components/DiagramComponents`, both
examples parsed with zero diagnostics and rendered twice to identical bytes
matching `examples/out`, the packed CLI matched byte for byte, the packed skill
and its two references asserted, the documented constructors checked against the
exported ones, and the packed README checked for the scene
API. It publishes nothing. It replaces `.tmp/consumer` and writes `dist` through the
package's normal `prepack` build.

`bun run brace:build` writes `src/brace-outline.ts` from
`scripts/brace-outline.json`, and `bun run brace:check` fails when the two
differ. `scripts/brace/` holds the measurement that produces the fixture,
and `./scripts/uv.sh` runs its scripts in the uv environment declared by the
root `pyproject.toml` and `uv.lock`. The environment sits at
`~/.cache/llm-arch-diagram/venv`, shared by every checkout, so a branch or
worktree does not build its own. `bun run python:check` asserts the lock is
current and every dependency imports.

`bun run font:measure` remeasures the system font advances with ego-browser and
writes `scripts/system-font-advances.json`. `bun run text-width` regenerates
`src/text-width.ts` from that file, and `bun run text-width:check` fails when
the two differ.

`visual:parity`, `component:parity`, and `evidence:contract` read the evidence
corpus: `reproduction/<slug>/workbuddy__hy4flash-free.html` and
`images/<slug>.webp` in the repository this package was extracted from. That
repository is not a dependency. `--corpus <dir>` or `LLM_ARCH_CORPUS` names it;
the default is the sibling checkout `../llm-arch-reproduction`. Outputs go under
this package's `.pstack/`.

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

The `repeat-brace` target does not read the reproduction page. Its reference
is the brace landmark measured on `images/<slug>.webp` and scaled into the
reference canvas. `anchoredDelta` compares the rendered brace box with the
original one, each against its own repeat panel's lower-left corner. The
landmarks come from `scripts/brace/measure.py`; see
[`scripts/brace/README.md`](scripts/brace/README.md) for the command.

## Limitations

- One main column with a right detail band. Notes sit around their anchors. No
  free placement or connector curves. Base component factories are internal.
  Existing low-level layout types remain available for compatibility, but are
  not part of the Skill's authoring workflow.
- A fixed 2000px canvas, no responsive reflow, no interactivity, and no export
  beyond the standalone HTML.
- Text widths come from a measured system font advance table. A glyph outside
  the table uses the fallback advance, so widths can drift. The table is
  measured on macOS with Chromium. On another platform, run `bun run
  font:measure` and `bun run text-width` to measure the resolved system font.
- Paint and type come from one fixed table, `DEFAULT_TOKENS`, which a caller can
  replace through `renderDiagram(doc, { tokens })`. Styling is limited to that
  table, the palette, the role table, and `detail.tone`.
- `0.1.0`: the API is pre-1.0 and may change between minor versions.
