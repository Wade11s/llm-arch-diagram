import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const EXAMPLE = readFileSync(
  fileURLToPath(new URL('../examples/tiny-model.mjs', import.meta.url)),
  'utf8',
).trim();

/** @type {import('@astryxdesign/cli/authoring').ReferenceDoc} */
export default {
  type: 'generic',
  name: 'draw-llm-architecture',
  title: 'Draw an LLM architecture diagram',
  description: 'Choose a recipe, author an llm-arch-diagram/2 document, repair diagnostics, and verify the result.',
  keywords: ['llm diagram', 'model architecture', 'transformer', 'moe', 'swiglu', 'residual'],
  skill: {
    name: 'draw-llm-architecture',
    description: 'Use when authoring or changing an LLM architecture diagram with llm-arch-diagram. Select a semantic recipe, write JSON, repair diagnostics, and verify the rendered structure.',
  },
  sections: [
    {
      id: 'choose-recipe',
      title: '1. Choose a recipe',
      content: [
        {
          type: 'prose',
          text: 'Use llm-arch-diagram for semantic LLM models, not free-form drawing. Read `{@command component DiagramComponents}` for scene constructors and `{@link generic:rich-text}` for emphasis and line breaks. Write `main`, `details`, and `notes` in visual order. Give the document, every node, and every detail part a stable id.',
        },
        {
          type: 'list',
          style: 'unordered',
          items: [
            'Use `stack` for a containing or repeated panel. Set `repeat.times` when one panel represents repeated blocks.',
            'Use `residual` when an add and a bypass surround operations. Put operations in visual order and attach a side input through `operation.side`.',
            'Use `detail` for an anchored explanation. Use `swiglu` for input, activation, gate, and output parts. Use `moe` for a router with shared and routed experts and their badges.',
            'Use `note` for an anchored text or bullet annotation. Choose its position and align from the needed reading order.',
          ],
        },
      ],
    },
    {
      id: 'author-recipe',
      title: '2. Author the recipe',
      content: [
        {
          type: 'prose',
          text: 'For a SwiGLU detail, name the input, activation, gate, and output parts. For MoE, name the router, shared expert, and routed expert. A later detail can anchor to one of those named parts. A note or detail must name an existing operation, stack, side box, detail panel, or detail part. Do not anchor to a note or a detail body id. Do not write coordinates, HTML, or SVG.',
        },
        {
          type: 'prose',
          text: 'Use `em(text)` for accent content and `br()` for a deliberate line break. Keep text in RichText arrays. This complete executable example is included in the package as `examples/tiny-model.mjs`.',
        },
        { type: 'code', lang: 'ts', code: EXAMPLE },
      ],
    },
    {
      id: 'repair-recipe',
      title: '3. Check and repair the recipe',
      content: [
        {
          type: 'prose',
          text: 'Write JSON with `JSON.stringify(doc)`. Run `llm-arch-diagram tiny-model.json tiny-model.html`. Read each `code`, `path`, and `message`, repair the document, and rerun. Never patch the generated HTML.',
        },
        {
          type: 'list',
          style: 'unordered',
          items: [
            'For `anchor.unknown`, choose an existing target or declare its id. For `id.duplicate`, rename the second declaration without changing its role.',
            'For `text.overflow`, shorten the text or add `br()` at a phrase boundary. For `layout.overlap`, change the semantic placement or note position.',
            'For a connection or port diagnostic after a valid semantic document, preserve the diagnostic as a library issue. Do not add coordinates or edit markup to hide it.',
          ],
        },
      ],
    },
    {
      id: 'verify-recipe',
      title: '4. Verify the recipe',
      content: [
        {
          type: 'list',
          style: 'ordered',
          items: [
            'Parse the JSON with `parseDiagram` and get no diagnostics from `checkDiagram`, or get a zero exit from the packed CLI.',
            'At native canvas size, check main order, residuals, stack nesting, every detail part, note anchors, text lines, and leaders against the task.',
            'Require no overlap, outside-canvas content, text overflow, dangling connection, or detached marker. Do not substitute HTML generation for semantic or visual review.',
          ],
        },
      ],
    },
  ],
};
