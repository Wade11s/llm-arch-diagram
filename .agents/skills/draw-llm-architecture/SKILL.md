---
name: draw-llm-architecture
description: "Use when authoring or changing an LLM architecture diagram with llm-arch-diagram. Select a semantic recipe, write JSON, repair diagnostics, and verify the rendered structure."
---

<!-- ASTRYX:START -->
<!-- astryx-managed sha256:749733fae3d6ab8f2b44d9ff2eb6628b2c354dc9e45a59cc74570d9004b15f71 -->
# Draw an LLM architecture diagram

Choose a recipe, author an llm-arch-diagram/2 document, repair diagnostics, and verify the result.

## 1. Choose a recipe

Use llm-arch-diagram for semantic LLM models, not free-form drawing. Read `bunx astryx component DiagramComponents` for scene constructors and `{@link generic:rich-text}` for emphasis and line breaks. Write `main`, `details`, and `notes` in visual order. Give the document, every node, and every detail part a stable id.

- Use `stack` for a containing or repeated panel. Set `repeat.times` when one panel represents repeated blocks.
- Use `residual` when an add and a bypass surround operations. Put operations in visual order and attach a side input through `operation.side`.
- Use `detail` for an anchored explanation. Use `swiglu` for input, activation, gate, and output parts. Use `moe` for a router with shared and routed experts and their badges.
- Use `note` for an anchored text or bullet annotation. Choose its position and align from the needed reading order.

## 2. Author the recipe

For a SwiGLU detail, name the input, activation, gate, and output parts. For MoE, name the router, shared expert, and routed expert. A later detail can anchor to one of those named parts. A note or detail must name an existing operation, stack, side box, detail panel, or detail part. Do not anchor to a note or a detail body id. Do not write coordinates, HTML, or SVG.

Use `em(text)` for accent content and `br()` for a deliberate line break. Keep text in RichText arrays. This complete executable example is included in the package as `examples/tiny-model.mjs`.

```ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  br,
  checkDiagram,
  detail,
  diagram,
  em,
  note,
  operation,
  renderDiagram,
  residual,
  stack,
  swiglu,
} from 'llm-arch-diagram';

export const doc = diagram({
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

const output = process.argv[2] ?? 'tiny-model-output';
mkdirSync(output, { recursive: true });
writeFileSync(join(output, 'tiny-model.json'), `${JSON.stringify(doc, null, 2)}\n`);
writeFileSync(join(output, 'tiny-model.html'), renderDiagram(doc).html);
console.log(`${join(output, 'tiny-model.html')}: 0 diagnostics`);
```

## 3. Check and repair the recipe

Write JSON with `JSON.stringify(doc)`. Run `llm-arch-diagram tiny-model.json tiny-model.html`. Read each `code`, `path`, and `message`, repair the document, and rerun. Never patch the generated HTML.

- For `anchor.unknown`, choose an existing target or declare its id. For `id.duplicate`, rename the second declaration without changing its role.
- For `text.overflow`, shorten the text or add `br()` at a phrase boundary. For `layout.overlap`, change the semantic placement or note position.
- For a connection or port diagnostic after a valid semantic document, preserve the diagnostic as a library issue. Do not add coordinates or edit markup to hide it.

## 4. Verify the recipe

1. Parse the JSON with `parseDiagram` and get no diagnostics from `checkDiagram`, or get a zero exit from the packed CLI.
2. At native canvas size, check main order, residuals, stack nesting, every detail part, note anchors, text lines, and leaders against the task.
3. Require no overlap, outside-canvas content, text overflow, dangling connection, or detached marker. Do not substitute HTML generation for semantic or visual review.
<!-- ASTRYX:END -->
