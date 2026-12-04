# ADR 0003 — the Agent authoring library

Status: superseded by the `llm-arch-diagram/2` implementation; its API reference is the [README](../../README.md). Scope: the package, then at `components/atlas-diagram/`. Supersedes ADR 0002. Paths under `components/`, `united-astryx/`, `50-layer/`, and `.pstack/` are in the evidence repository `llm-arch-reproduction`.

The current semantic API and validation contract are in the [README](../../README.md). This ADR records the earlier `atlas-diagram/1` design.

## Goal

Provide an importable TypeScript package for authoring LLM architecture diagrams.
An AI Agent must describe model semantics instead of HTML attributes and SVG paths.
The package must render the visual style used in `images/`.

The first release includes Llama 3 and DeepSeek-V3 examples. The existing gallery
and its compiler stay unchanged.

## Design selection

Three independent candidates compared document, builder, and TSX interfaces. Two
initial runs produced no artifact and were replaced. All three final artifacts were
read in full. The configured judge pool had no provider different from the parent,
so the cross-judge step did not run.

Scores use a 1 to 5 scale. Higher is better.

| Criterion | Candidate 1 | Candidate 2 | Candidate 3 |
|---|---:|---:|---:|
| Agent authoring and repair | 3 | 4 | 4 |
| Coverage of both references | 3 | 4 | 5 |
| Deterministic geometry | 4 | 4 | 5 |
| Package and Astryx seams | 2 | 3 | 4 |
| Verification design | 5 | 4 | 5 |
| Total | 17 | 19 | 23 |

Candidate 3 is the base. Its recursive flows and generic detail panels cover more
models without new node types. Its HTML and SVG renderer also agrees with the
measurements in ADR 0001.

The synthesis adds three grafts:

- Candidate 2 contributes top-to-bottom document order, a `Residual` node that owns
  its plus and bypass, and semantic `SwiGLU` and `MoE` detail bodies.
- Candidate 1 contributes path-addressed diagnostics and an Agent repair test.
- Candidate 2 contributes a single override table. Node-local position fields are
  rejected.

Candidate 1's pure SVG renderer and Candidate 2's dependency on the gallery theme
are rejected. ADR 0001 measured more text spill in pure SVG. An external package
must not import source files from `united-astryx/`.

## Data shapes

`DiagramDoc` is the canonical value. Constructors return this value. `parseDiagram`
returns the same value from unknown JSON. Layout and rendering do not change it.

```ts
type NonEmpty<T> = readonly [T, ...T[]];
type NodeId = string & {readonly __brand: 'NodeId'};
type RichRun = string | {readonly em: string} | {readonly br: true};
type RichText = readonly RichRun[];

type Operation = {
  readonly kind: 'operation';
  readonly id: NodeId;
  readonly role: 'io' | 'embedding' | 'norm' | 'attention' | 'ffn' | 'moe' | 'router' | 'output' | 'generic';
  readonly label: RichText;
  readonly tone?: 'plain' | 'muted' | 'emphasis';
  readonly side?: {readonly id: NodeId; readonly label: RichText};
};

type Junction = {
  readonly kind: 'junction';
  readonly id: NodeId;
  readonly operator: 'add' | 'multiply';
};

type Row = {
  readonly kind: 'row';
  readonly id: NodeId;
  readonly children: NonEmpty<Operation | Junction>;
};

type Residual = {
  readonly kind: 'residual';
  readonly id: NodeId;
  readonly children: NonEmpty<Operation>;
};

type Stack = {
  readonly kind: 'stack';
  readonly id: NodeId;
  readonly tone: 'neutral' | 'contrast' | 'accent';
  readonly repeat?: {readonly times: number};
  readonly children: NonEmpty<FlowNode>;
};

type FlowNode = Operation | Junction | Row | Residual | Stack;

type SwiGLU = {
  readonly kind: 'swiglu';
  readonly input: RichText;
  readonly activation: RichText;
  readonly gate: RichText;
  readonly output: RichText;
};

type MoE = {
  readonly kind: 'moe';
  readonly router: RichText;
  readonly shared: {readonly label: RichText; readonly badge: string};
  readonly routed: {readonly label: RichText; readonly badge: string};
};

type DetailBody = Stack | SwiGLU | MoE;

type Detail = {
  readonly kind: 'detail';
  readonly id: NodeId;
  readonly anchor: NodeId;
  readonly title?: RichText;
  readonly tone: 'neutral' | 'accent';
  readonly body: DetailBody;
};

type Note = {
  readonly kind: 'note';
  readonly id: NodeId;
  readonly anchor?: NodeId;
  readonly place: 'left' | 'right' | 'detail' | 'footer';
  readonly text?: RichText;
  readonly bullets?: NonEmpty<RichText>;
};

type Override =
  | {readonly kind: 'nudge'; readonly dx: number; readonly dy: number}
  | {readonly kind: 'size'; readonly width: number; readonly height: number};

type DiagramDoc = {
  readonly spec: 'atlas-diagram/1';
  readonly id: NodeId;
  readonly title: RichText;
  readonly accent: 'blue' | 'orange' | 'green' | 'pink' | 'cyan' | 'red' | 'teal';
  readonly width?: number;
  readonly entrance?: RichText;
  readonly main: NonEmpty<FlowNode>;
  readonly details: readonly Detail[];
  readonly notes: readonly Note[];
  readonly overrides: Readonly<Record<string, Override>>;
};
```

`main` follows visual order from top to bottom. Flow arrows point upward. A
`Residual` adds a plus above its children and derives the bypass from the bottom
child. A `Stack` with `repeat` draws one body, a brace, and a count.

`SwiGLU` owns four operation boxes and a multiply junction. `MoE` owns a router,
two visible experts, an ellipsis, badges, and a sum junction. Both are detail
bodies. The main model column uses only `FlowNode` values.

## Public interface

Object arguments are the default. `em` and `br` construct rich text.

```ts
export {
  diagram, operation, junction, row, residual, stack,
  detail, note, swiglu, moe, em, br,
} from './author.js';

export function parseDiagram(input: unknown): DiagramDoc;
export function checkDiagram(doc: DiagramDoc): readonly Diagnostic[];
export function layoutDiagram(doc: DiagramDoc, metrics?: Metrics): PlacedDiagram;
export function renderDiagram(doc: DiagramDoc, options?: RenderOptions): RenderedDiagram;

export interface Diagnostic {
  readonly code: string;
  readonly path: string;
  readonly message: string;
}

export interface PlacedDiagram {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly PlacedNode[];
  readonly wires: readonly Wire[];
}

export interface RenderedDiagram {
  readonly html: string;
  readonly placed: PlacedDiagram;
  readonly diagnostics: readonly Diagnostic[];
}
```

`diagram` and `parseDiagram` reject duplicate ids, unknown anchors, invalid repeat
counts, empty children, and unknown override keys. Diagnostics use paths such as
`main[0].children[2].id`. `renderDiagram` rejects overlapping nodes, text overflow,
and geometry outside the canvas.

`layoutDiagram` and `renderDiagram` are pure. They do not read the DOM, a clock, a
locale, or a font file. `renderDiagram` returns a standalone HTML document with
absolute HTML nodes and an SVG connector layer.

## Geometry

One metrics table owns canvas margins, column widths, gaps, panel padding, node
sizes, and connector lanes. One text advance table estimates Figtree widths. Both
tables contain integers. The package includes the script that regenerates the text
advance table.

Layout runs in six steps:

1. Measure the main column and each nested container.
2. Place the main column in document order.
3. Place side operations beside their anchors.
4. Place details in document order in the right column.
5. Place notes in their requested left, right, detail, or footer lanes.
6. Apply overrides and derive all wires from the final rectangles.

A nudge changes only its target. A size override changes only its target width and
height. Neither override reflows siblings. Overlap checks still run.

The renderer does not accept caller markup, CSS classes, SVG paths, or tag names.
Text is escaped at the renderer boundary.

## Package modules

| Module | Owns | Must not import |
|---|---|---|
| `src/model.ts` | canonical types and placed geometry | Astryx, DOM, Node libraries |
| `src/author.ts` | constructors and id validation | layout, renderer |
| `src/parse.ts` | unknown JSON and diagnostics | layout, renderer |
| `src/metrics.ts` | geometry constants | theme, model content |
| `src/text-width.ts` | generated Figtree advances | DOM, font files |
| `src/layout.ts` | rectangles and wires | HTML, Astryx, files |
| `src/check.ts` | geometric diagnostics | renderer |
| `src/render.ts` | HTML and SVG output | files, per-model branches |
| `src/theme.ts` | the package's Astryx diagram theme | gallery source |
| `src/index.ts` | public exports | internal implementation exports |
| `cli/render.ts` | arguments, file input, and file output | layout rules |
| `components/DiagramComponents.tsx` | Astryx component family exports | React |
| `docs/draw-llm-architecture.doc.mjs` | the Agent Skill | copied type declarations |

The package owns its Astryx theme. `tokensFromTheme` resolves it with
`resolveThemeTokens`. A caller can supply another Astryx theme. Theme changes can
change paint and type metrics, but the same tokens and document must always produce
the same rectangles.

The Astryx integration registers the constructor family and one reference doc.
The reference doc has `skill.name: 'draw-llm-architecture'`. Astryx writes that doc
as a Skill in consumer projects. The package does not keep a second Skill copy.

## Coexistence with the gallery

This package does not import or move `united-astryx/diagram/`. It does not import
the stale `components/50-layer/` copy. ADR 0002's compiler migration is no longer
the package plan.

The old compiler keeps ordered attributes because its job is byte-preserving
migration. The new package keeps semantic nodes because its job is correct
authoring. A later gallery migration can join them behind one renderer, but that
migration is not part of this release.

## Verification

The first release is done when all these checks pass:

1. `bun run typecheck` checks source, examples, tests, and Astryx docs.
2. `bun test` checks behavior through the public interface.
3. Both examples render twice to identical bytes and pass geometry checks.
4. Each invalid document reports a stable code and document path.
5. `bunx astryx integration check --strict` reports zero errors and warnings.
6. `bunx astryx integration verify` packs and checks the consumer imports.
7. A clean temporary project installs the tarball and renders both examples.
8. A fresh Agent uses only the installed Skill and package docs to author a new
   Mistral 7B diagram. Its document must parse and render without source edits.
9. A real browser captures both examples at native size. The captures have no
   text spill, unintended overlap, or canvas overflow. A human compares them
   with `images/llama-3-8b.webp` and `images/deepseek-v3.webp`.
10. Files under `united-astryx/` keep their pre-change hashes.

The existing `proof.mjs` baseline is red at 234 of 264 files. This release does
not claim to fix that old gate. The evidence is in
`.pstack/agent-diagram-library/baseline.log`.

## Delivery units

1. Add the package, canonical types, constructors, parser, and validation tests.
2. Add layout, checks, renderer, and deterministic unit fixtures.
3. Add both examples and browser inspection.
4. Add the Astryx integration, packaged Skill, tarball consumer test, and fresh
   Agent authoring test.

Each unit must pass its checks before the next unit starts.
