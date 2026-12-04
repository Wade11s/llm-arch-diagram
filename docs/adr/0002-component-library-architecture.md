# ADR 0002 — the component library's architecture

Status: superseded by ADR 0003. Scope: `components/`. ADR 0001 chose what the
legacy compiler contains. This ADR proposed packaging that compiler, while ADR 0003
chooses a separate semantic authoring package and leaves the gallery unchanged.

## Goal, and the smallest change that meets it

Goal: a library someone else can import, not a folder of files inside one app. The
smallest change that gets there is a package boundary with one owner per piece of
state, not a rewrite of the layer.

Today the layer lives at `united-astryx/diagram/src/` (measured, 22 files, byte
parity 264/264). `components/50-layer/` is a stale copy of the same code, kept from
before the migration. Two copies is the failure this ADR removes.

## Two shapes

**Shape A, leave it in the app.** `united-astryx/diagram` stays the only copy and is
imported by relative path from anywhere that needs it. Cost near zero. It fails the
ask: a consumer outside `united-astryx` cannot depend on `../united-astryx/diagram`
without copying it, which is exactly the duplicate we already have.

**Shape B, a package with a core and two ports.** `components/atlas-diagram/` becomes
the package. The core owns tokens, the tree model, the primitives and the serializer,
and imports nothing but the standard library. A CLI port owns `fs`, reading the
authored canvases. The app keeps its theme choice and its page shell and depends on
the package. This is the shape.

Chosen because each piece of state gets one owner and each task gets one way to do
it: attribute order is owned by the serializer, not by callers; the token table is
owned by the core, not by the app or the canvas stylesheet; only the CLI touches the
filesystem; only the app decides which theme applies.

## Data shapes first

```ts
// core/tokens.ts — one owner for every value a canvas may name
type TokenName = 'ink' | 'surface' | 'panel' | 'accent' | 'onFill' | 'hairline' | 'wash';
type RadiusStep = 0 | 4 | 8 | 14 | 24 | 35 | 56 | 999;
type StrokeStep = 2 | 3 | 4 | 5 | 6;
type TypeStep   = 19 | 24 | 29 | 33 | 39 | 88;
interface Tokens { readonly colour: Readonly<Record<TokenName, string>>; /* + the three ladders */ }

// core/model.ts — the only thing the primitives produce and the serializer reads
type StyleDecl = readonly [property: string, value: string];
interface EmittedNode {
  readonly tag: string;                       // 'div' | 'svg' | 'path' | 'text' | …
  readonly attrs: readonly IrAttr[];           // [name, value, quote, gap] in source order
  readonly children: readonly (EmittedNode | {raw: string})[];
  readonly selfClosing?: boolean;
}
// iref: the authored attribute order is data, because the corpus has 115 distinct
// orders for svg-text alone and every one of them is preserved (measured in ADR 0001).

// core/primitives.ts — props in, EmittedNode out, no side effects
interface BoxProps    { readonly place: Place; readonly size: Size; readonly text?: string; readonly tokens?: Partial<Look> }
interface PanelProps  { readonly place: Place; readonly size: Size; readonly look?: Partial<Look> }
interface LabelProps  { readonly place: Place; readonly text: string; readonly look?: Partial<Look> }
interface BadgeProps  { readonly place: Place; readonly text: string }
interface GlyphProps  { readonly place: Place; readonly glyph: '+' | '×' | 'σ' }
interface ArrowProps  { readonly from: Point; readonly to: Point; readonly head?: boolean }
interface DashNoteProps { readonly from: Point; readonly to: Point; readonly pattern?: string }
interface CellProps   { readonly place: Place; readonly size: Size }
```

`Place`, `Size`, `Look` are the only shared shapes. Anything a caller must not know
(attribute quoting, style dialect, class passthrough, the whitespace between tags)
stays inside the serializer and never appears in a prop.

## Module map, with the owner of each piece of state

| Module | Owns | May import | Must not |
|---|---|---|---|
| `core/tokens.ts` | every colour, radius, stroke, type step | nothing | import the theme package, read files |
| `core/model.ts` | node and attribute types | `core/tokens` types | know about `fs`, DOM or React |
| `core/style.ts` | the four inline-style dialects | `core/model` | guess at a caller's intent |
| `core/serialize.ts` | attribute order, quoting, whitespace | `core/model` | branch on a canvas slug |
| `core/primitives.ts` | the eight primitives | `core/model`, `core/tokens` | emit a `div` that is not a canvas root |
| `core/design.ts` | the design pass over an emitted tree | `core/model`, `core/tokens` | read a slug's correction table |
| `ir/*` | parse authored HTML, resolve CSS, assign roles | node built-ins only | render anything |
| `cli/build.ts` | `fs`, paths, output files | everything above | contain a per-canvas rule (those live in `corrections.ts`) |
| `app adapter` (stays in `united-astryx`) | theme choice, page shell, routes | the package's public entry | reach into `core/*` internals |

Public entry, deliberately small:

```ts
export {TOKENS, type Tokens} from './core/tokens.ts';
export {Box, Panel, Label, Badge, Glyph, Arrow, DashNote, Cell} from './core/primitives.ts';
export {parseCanvas, type IrDocument} from './ir/parse.ts';
export {buildCanvas, type Level, type BuildOptions} from './build.ts';
```

Everything else is internal. A caller that needs more is a caller whose need belongs
in this file or nowhere.

## Boundaries

`fs` appears in `cli/` and nowhere else. The core is pure: same IR in, same bytes out.
No DOM, no React, no theme package inside the core. The app passes a `Tokens` value
in, which is how a second theme becomes possible without touching the library.

The published entry takes an `IrDocument`, not a path. That single choice keeps the
package usable from a browser build later without a second code path.

## Invariants the library enforces at runtime

1. `serialize(parse(x)) === x` per canvas. A canvas that stops round-tripping stops
   the build.
2. Byte parity for both outputs against a frozen baseline (264/264 today).
3. Every correction matches exactly once, or the build fails.
4. No raw hex, no raw px and no `<div>` outside `tokens.ts` and `corrections.ts`;
   enforced by `lint.mjs`, 0 findings today.
5. The token table equals the Astryx diagram theme, checked by `theme-check.mjs`.

## Test strategy

| Layer | Test | Why it can fail |
|---|---|---|
| serializer | golden fixtures, one per attribute shape (multiline tags, mixed style dialects, self-closing SVG) | a byte change shows up as a diff, not a screenshot |
| primitives | prop → node snapshots | a prop that no longer reaches the attribute list |
| parse | 132 authored canvases round-trip | the corpus changes under us |
| build | 132 byte comparisons against the frozen baseline | any layer change that shifts output |
| design pass | token equality against the theme | the theme moves and the copy drifts |

Screenshots stay out of the gate. The renderer is nondeterministic here (control:
24/34 identical), so pixels are evidence for a human, not a pass/fail.

## Migration, in units that each end in a check

1. `components/atlas-diagram/` gets `package.json` (`type: module`, `exports: {'.': './src/index.ts'}`, `sideEffects: false`) and the core files moved from `united-astryx/diagram/src/`. Check: `tsc --noEmit` in the package alone.
2. `united-astryx/diagram/` keeps `build.mjs`, `proof.mjs`, `lint.mjs`, `corrections.ts`, `tokens.ts` and imports the package. Check: proof 264/264 unchanged.
3. Delete `components/50-layer/`. Check: nothing imports it (`grep -r 50-layer`).
4. Delete `united-astryx/diagram/src/{parse,tree,css,roles,model,serialize,style,components,render,extract}.ts` once the package owns them. Check: `tsc -b` and proof still green.
5. Add the package to a root workspace so `bun install` links it instead of a `file:` path. Check: clean install then `bun run build` from `united-astryx`.

Cost: one package boundary, one import rewrite, and a `file:` or workspace resolution
until step 5. The core stays pure, so this is mechanical.

## What the library deliberately does not include

- Molecules (FFN module, expert grid). Measured marginal coverage +0 in ADR 0001.
- A React renderer. React cannot express authored attribute order, and byte parity is
  the gate; a React adapter would be a second serializer with its own diff surface.
- The runtime layout normalizer. Folding `diagramFix.js` into the build is its own
  change and needs a build-time browser.
- The review-note ops. Those are content, they apply to one canvas, and they live
  beside the corrections, not in the library.
