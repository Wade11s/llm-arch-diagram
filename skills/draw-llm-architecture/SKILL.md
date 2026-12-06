---
name: draw-llm-architecture
description: "Use when authoring or changing an LLM architecture diagram with llm-arch-diagram. Select a semantic recipe, write JSON, repair diagnostics, and verify the rendered structure."
---

# Draw an LLM architecture diagram

Choose a recipe, author an `llm-arch-diagram/2` document, repair diagnostics, and verify the result. The package owns placement, geometry checks, and one standalone HTML file.

Install the package in the project that runs the diagram: `bun add llm-arch-diagram`, or `npm install llm-arch-diagram`.

## 1. Choose a recipe

Use llm-arch-diagram for semantic LLM models, not free-form drawing. Read [references/constructors.md](references/constructors.md) for the scene constructors, [references/rich-text.md](references/rich-text.md) for emphasis and line breaks, and [references/style.md](references/style.md) for the measured visual language of the reference diagrams. Write `main`, `details`, and `notes` in visual order. Give the document, every node, and every detail part a stable id.

- Use `stack` for a containing or repeated panel. Set `repeat.times` when one panel represents repeated blocks.
- Use `residual` when an add and a bypass surround operations. Put operations in visual order and attach a side input through `operation.side`.
- Use `detail` for an anchored explanation. Use `swiglu` for input, activation, gate, and output parts. Use `moe` for a router with shared and routed experts and their badges.
- Use `note` for an anchored text or bullet annotation. Choose its position and align from the needed reading order.

## 2. Author the recipe

For a SwiGLU detail, name the input, activation, gate, and output parts. For MoE, name the router, shared expert, and routed expert. A later detail can anchor to one of those named parts. A note or detail must name an existing operation, stack, side box, detail panel, or detail part. Do not anchor to a note or a detail body id. Do not write coordinates, HTML, or SVG.

Use `em(text)` for accent content and `br()` for a deliberate line break. Keep text in RichText arrays.

Run the packaged example from the project root with `node node_modules/llm-arch-diagram/examples/tiny-model.mjs .atlas/tiny`. It writes the JSON and the HTML after `checkDiagram` returns no diagnostics. Start from that file and change the model.

## 3. Check and repair the recipe

Write JSON with `JSON.stringify(doc)`. Run `bunx llm-arch-diagram tiny-model.json tiny-model.html`. Read each `code`, `path`, and `message`, repair the document, and rerun. Never patch the generated HTML.

- For `anchor.unknown`, choose an existing target or declare its id. For `id.duplicate`, rename the second declaration without changing its role.
- For `text.overflow`, shorten the longest label first, move counts and dimensions into a note, or add `br()` at a phrase boundary. For `layout.overlap`, shorten the labels in the colliding column or change the semantic placement or note position.
- For a connection diagnostic on a note, move the note to an above or below position or fold its text into a label. Change the document and rerun until the diagnostic clears.

## 4. Verify the recipe

1. Parse the JSON with `parseDiagram` and get no diagnostics from `checkDiagram`, or get a zero exit from the packed CLI.
2. At native canvas size, check main order, residuals, stack nesting, every detail part, note anchors, text lines, and leaders against the task.
3. Require no overlap, outside-canvas content, text overflow, dangling connection, or detached marker. Do not substitute HTML generation for semantic or visual review.

The full document contract is in the installed package: palette, role table, detail bodies, note positions, ids, CLI, and every diagnostic code. Read `node_modules/llm-arch-diagram/README.md`, resolved from the project root.
