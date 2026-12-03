/** @type {import('@astryxdesign/cli/authoring').ReferenceDoc} */
export default {
  type: 'generic',
  name: 'draw-llm-architecture',
  title: 'Draw an LLM architecture diagram',
  description: 'Author, check, and render a model architecture diagram with atlas-diagram.',
  keywords: ['llm diagram', 'model architecture', 'transformer diagram', 'diagram'],
  skill: {
    name: 'draw-llm-architecture',
    description:
      'Use when authoring or changing an LLM architecture diagram: Llama, DeepSeek, MoE, transformer blocks, or any model diagram built with atlas-diagram. Covers the constructors, validation, rendering, and the commands that verify the result.',
  },
  sections: [
    {
      id: 'author-the-document',
      title: 'Author the document',
      content: [
        {
          type: 'prose',
          text: 'Install the package with `{@pm install atlas-diagram}`. Read the constructor types first: `{@command component DiagramComponents}` lists every constructor, its arguments, and a small example. The package root exports them all. Every label and note is a `RichText` array, and `em(text)` paints one run in the model accent while `br()` ends the line there.',
        },
        {
          type: 'code',
          lang: 'ts',
          code: `import {diagram, operation, residual, stack, detail, note, em} from 'atlas-diagram';

export const doc = diagram({
  id: 'tiny-model',
  title: ['Tiny model'],
  accent: 'blue',
  main: [
    stack({
      id: 'block',
      tone: 'neutral',
      repeat: {times: 4},
      children: [
        residual({
          id: 'attention-residual',
          children: [
            operation({id: 'attention', role: 'attention', label: ['Masked ', em('grouped-query'), ' attention'], tone: 'emphasis'}),
            operation({id: 'norm-1', role: 'norm', label: ['RMSNorm']}),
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
          operation({id: 'qkv', role: 'attention', label: ['QKV projection']}),
          operation({id: 'softmax', role: 'generic', label: ['Softmax']}),
        ],
      }),
    }),
  ],
  notes: [note({id: 'heads', anchor: 'attention', place: 'left', text: [em('32'), ' heads']})],
});`,
        },
        {
          type: 'prose',
          text: 'Describe what the model does, not where it sits. The package derives every rectangle and wire. Add an override only for a deliberate exception. The two detail bodies take named arguments: `swiglu({input, activation, gate, output})` draws the activation and gate branches into a multiply junction, and `moe({router, shared, routed})` draws a router, one shared expert, and the routed experts. The `shared` and `routed` experts are `{label, badge}` pairs. Completion criterion: the document is a `DiagramDoc` value with unique ids. Every detail anchors to a main-column node or a detail panel and never to itself; a left or right note anchors the same way. A detail note may omit its anchor and then follows the detail panels, and a footer note needs none. Anchoring to a note or to a detail body is rejected.',
        },
      ],
    },
    {
      id: 'check-and-render',
      title: 'Check and render',
      content: [
        {
          type: 'prose',
          text: '`checkDiagram` returns diagnostics without throwing, each with a stable code and a document path such as `main[0].children[1].id`. `parseDiagram` runs the same checks on unknown JSON. `renderDiagram` throws when the geometry would overlap, spill text, or leave the canvas. Repair the document until every list is empty. Omit `width` and the canvas auto-sizes to the content; an explicit `width` is exact and never reflows, so a width narrower than the content reports `layout.outside-canvas` at `width` instead of shrinking anything. Note text is rich text and may contain `br()`. A note in the left or right lane gets 240px per line: when `checkDiagram` reports `text.overflow`, insert `br()` at a phrase boundary in that note.',
        },
        {
          type: 'code',
          lang: 'ts',
          code: `import {writeFileSync} from 'node:fs';
import {checkDiagram, renderDiagram} from 'atlas-diagram';

const diagnostics = checkDiagram(doc);
if (diagnostics.length > 0) throw new Error(JSON.stringify(diagnostics, null, 2));
const {html} = renderDiagram(doc);
writeFileSync('tiny-model.html', html);`,
        },
        {
          type: 'prose',
          text: 'The same document always renders the same bytes. `renderDiagram` accepts an optional Astryx theme through `theme`. The `atlas-diagram` CLI reads a JSON document and writes that standalone HTML:',
        },
        {
          type: 'code',
          lang: 'bash',
          code: 'atlas-diagram tiny-model.json tiny-model.html',
        },
      ],
    },
    {
      id: 'verify',
      title: 'Verify',
      content: [
        {
          type: 'list',
          style: 'unordered',
          items: [
            '`checkDiagram` returns `[]`, or every diagnostic is repaired.',
            '`renderDiagram` returns without throwing, so no node overlaps, no text overflows, and every wire stays on the canvas.',
            'The CLI exits 0 for the JSON document and writes the same HTML as the in-process renderer.',
            'Open the HTML at its native size and compare it with the model you meant to draw.',
          ],
        },
        {
          type: 'prose',
          text: 'The package ships its declarations, `dist/src/index.d.ts`, for the placed geometry, diagnostics, and option types the component reference does not list. Keep the document semantic: a detail body or a note is data, never markup.',
        },
      ],
    },
  ],
};
