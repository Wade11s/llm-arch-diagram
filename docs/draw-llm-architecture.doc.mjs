/** @type {import('@astryxdesign/cli/authoring').ReferenceDoc} */
export default {
  type: 'generic',
  name: 'draw-llm-architecture',
  title: 'Draw an LLM architecture diagram',
  description: 'Author, check, and render a model architecture diagram with atlas-diagram.',
  keywords: ['llm diagram', 'model architecture', 'transformer diagram', 'diagram', 'scene api'],
  skill: {
    name: 'draw-llm-architecture',
    description:
      'Use when authoring or changing an LLM architecture diagram: Llama, DeepSeek, MoE, transformer blocks, or any model diagram built with atlas-diagram. Covers the atlas-diagram/2 scene API, the document palette, natural sizes, detail bodies and internal anchors, note positions, validation, rendering, and browser comparison.',
  },
  sections: [
    {
      id: 'author-the-document',
      title: 'Author the document',
      content: [
        {
          type: 'prose',
          text: 'Install the package with `{@pm install atlas-diagram}`. Read the constructor types first: `{@command component DiagramComponents}` lists every constructor, its arguments, and a small example. The package root exports them all. Every label and note line is a `RichText` array, and `em(text)` paints one run in the document accent while `br()` ends the line there.',
        },
        {
          type: 'code',
          lang: 'ts',
          code: `import {br, detail, diagram, em, note, operation, residual, stack, swiglu} from 'atlas-diagram';

export const doc = diagram({
  id: 'tiny-model',
  title: ['Tiny model'],
  palette: {title: '#0076ba', accent: '#0076ba', repeat: '#929292'},
  main: [
    stack({
      id: 'decoder',
      tier: 'outer',
      children: [
        operation({id: 'output', role: 'output', label: ['Linear output layer']}),
        stack({
          id: 'blocks',
          tier: 'repeat',
          repeat: {times: 4},
          children: [
            residual({
              id: 'ffn-residual',
              children: [
                operation({id: 'ffn', role: 'ffn', label: ['Feed forward']}),
                operation({id: 'norm-2', role: 'norm', label: ['RMSNorm 2']}),
              ],
            }),
            residual({
              id: 'attention-residual',
              children: [
                operation({
                  id: 'attention',
                  role: 'attention',
                  label: ['Masked ', em('grouped-query'), br(), 'attention'],
                  side: {id: 'rope', label: ['RoPE']},
                }),
                operation({id: 'norm-1', role: 'norm', label: ['RMSNorm 1']}),
              ],
            }),
          ],
        }),
        operation({id: 'embedding', role: 'embedding', label: ['Token embedding layer']}),
      ],
    }),
    operation({id: 'text', role: 'io', label: ['Tokenized text']}),
  ],
  details: [
    detail({
      id: 'ffn-detail',
      anchor: 'ffn',
      title: ['Feed forward'],
      tone: 'neutral',
      body: swiglu({
        id: 'swiglu',
        input: {id: 'swiglu-input', label: ['Linear layer']},
        activation: {id: 'swiglu-activation', label: ['SiLU activation']},
        gate: {id: 'swiglu-gate', label: ['Linear layer']},
        output: {id: 'swiglu-output', label: ['Linear layer']},
      }),
    }),
  ],
  notes: [
    note({id: 'heads', anchor: 'attention', position: 'above-right', align: 'end', text: [em('32'), ' heads']}),
    note({id: 'context', anchor: 'blocks', position: 'left', text: ['Native context', br(), em('8,192'), ' tokens']}),
    note({id: 'hidden', anchor: 'ffn-detail', position: 'below', align: 'end', text: ['Hidden layer', br(), 'dimension of ', em('14,336')]}),
  ],
  entrance: ['Sample input text'],
});`,
        },
        {
          type: 'prose',
          text: 'The `palette` object holds three colours. `title` paints the title, `accent` paints emphasis runs and accent details, and `repeat` fills the repeat tier. The validated Astryx theme supplies ink, the outer grey, the dark attention fill, and white text. A palette value must be a six-digit hex colour.',
        },
        {
          type: 'prose',
          text: 'Describe the model, not its coordinates. `main` is the model column in visual order. A `stack` wraps its children, `tier: "outer"` draws the theme grey panel, and `tier: "repeat"` draws the document repeat colour. Setting `repeat` adds the brace and count. A `residual` derives its add and bypass from the adjacent structure. Every id shares one namespace across the main column, details, and notes.',
        },
        {
          type: 'prose',
          text: 'Every box measures its label. A role sets a minimum width, a row height, a fill, and a type size. The box grows past that minimum to fit its text and never stretches to the parent panel. Attention allows a second line, and the `io` role has its own height. The canvas is 2000px wide and its height follows the content.',
        },
      ],
    },
    {
      id: 'details-and-notes',
      title: 'Details and notes',
      content: [
        {
          type: 'prose',
          text: 'A detail body is `swiglu(...)` or `moe(...)`. Each named part is `{id, label}`, and each MoE expert adds a `badge` string. A part id joins the document namespace, so it cannot repeat, and it becomes an anchor target. The body id is declared too but is not an anchor.',
        },
        {
          type: 'prose',
          text: '`detail.anchor` names a main-column node, a side box, another detail panel, or a named part inside a detail. A detail cannot anchor itself, and a note is never an anchor. The right band fills in array order, not in anchor order. Connectors resolve after every rectangle is placed, so an anchor may name a part inside a detail declared later. To anchor a SwiGLU panel to the shared expert of a MoE panel, set `anchor: "shared-expert"` and give that expert `id: "shared-expert"`.',
        },
        {
          type: 'prose',
          text: 'Choose the most specific node that the detail explains. A MoE detail for the main model anchors to the main `moe` operation, not to the enclosing stack. A SwiGLU detail for an expert anchors to that named expert part. Multiple details may name the same anchor. Their array order controls the right band, not the meaning of the anchor.',
        },
        {
          type: 'prose',
          text: 'A note needs `anchor` and `position`, plus `text`, `bullets`, or both. `left` and `right` sit in the lane outside the panel that holds the anchor, starting below the anchor. The six `above` and `below` positions sit against the anchor box: `-left` starts at its left edge, the bare name is centred, and `-right` starts at its right edge. `align` shifts a bare above or below note to `start`, `center`, or `end`. On `above-right` and `below-right`, `align: "end"` right-aligns the note beside the anchor. `align` does nothing for left, right, above-left, and below-left.',
        },
        {
          type: 'prose',
          text: 'Notes measure their own lines and avoid earlier notes and painted boxes. The leader from a note to its anchor has no arrow. A bullet line is smaller than the note text and sits on its own row, so keep each bullet short. Use `em()` for accent numbers and for an accent heading such as `Resource savings:`.',
        },
      ],
    },
    {
      id: 'check-and-render',
      title: 'Check and render',
      content: [
        {
          type: 'prose',
          text: '`checkDiagram` lays the document out and returns geometry diagnostics without throwing. `parseDiagram` reads unknown JSON, requires `spec: "atlas-diagram/2"`, and applies the same structural checks as the constructors. `renderDiagram` rejects the same geometry problems and returns `{html, placed, diagnostics}`. Repair the document until every list is empty.',
        },
        {
          type: 'code',
          lang: 'ts',
          code: `import {writeFileSync} from 'node:fs';
import {checkDiagram, renderDiagram} from 'atlas-diagram';

const diagnostics = checkDiagram(doc);
if (diagnostics.length > 0) throw new Error(JSON.stringify(diagnostics, null, 2));
const {html, placed} = renderDiagram(doc);
writeFileSync('tiny-model.html', html);
console.log(placed.width, placed.height);`,
        },
        {
          type: 'prose',
          text: 'A diagnostic carries a stable code and a document path such as `main[0].children[1].label[0]`. Structural codes are `id.invalid`, `id.duplicate`, `children.empty`, `repeat.invalid`, `rich-text.invalid`, `anchor.unknown`, `anchor.invalid`, `field.missing`, `field.invalid`, `enum.invalid`, `kind.invalid`, and `spec.unsupported`. Geometry codes are `layout.overlap`, `layout.outside-canvas`, and `text.overflow`. For `text.overflow`, add `br()` at a phrase boundary or shorten the label.',
        },
        {
          type: 'prose',
          text: 'The same document always renders the same bytes. `renderDiagram` accepts an optional Astryx `theme`. The `tokens` and `metrics` options exist for a caller that already resolved them. The CLI reads one JSON document and writes that standalone HTML:',
        },
        {
          type: 'code',
          lang: 'bash',
          code: `atlas-diagram tiny-model.json tiny-model.html
cat tiny-model.json | atlas-diagram - - > tiny-model.html`,
        },
        {
          type: 'prose',
          text: '`JSON.stringify(doc)` writes a valid input. A rejected document exits 1 and prints every diagnostic as `atlas-diagram: <code> at <path>: <message>`. A usage error exits 2, and `--help` prints the usage line.',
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
            '`checkDiagram(doc)` returns `[]`, or every diagnostic is repaired.',
            '`renderDiagram(doc)` returns without throwing, so no node overlaps, no text overflows, and every wire stays on the canvas.',
            'The CLI exits 0 for the JSON document and writes the same bytes as the in-process renderer.',
            'The browser report lists no clipped element, and the repeated screenshot is identical to the first.',
          ],
        },
        {
          type: 'prose',
          text: 'Open the HTML at its native canvas size. The canvas is 2000px wide, so a fit-to-window view hides text overflow. Compare the output with the original architecture image, not with a memory of the model. Structural relations come first: the main column, every residual, each stack, each detail body, and every note anchor.',
        },
        {
          type: 'prose',
          text: 'From a checkout, run the full set. `check` covers the strict typecheck, the measured font table, behavior tests, both examples, and the golden bytes. `consumer:check` packs the tarball, installs it, exercises the public entry points, the CLI, both Astryx docs, and the generated Skill. The visual script needs ego-browser and ImageMagick 7.',
        },
        {
          type: 'code',
          lang: 'bash',
          code: `cd components/atlas-diagram
{@pm run check}
{@pm run consumer:check}
{@command integration verify}
{@pm run visual:parity --output .pstack/atlas-visual-parity/final}`,
        },
        {
          type: 'prose',
          text: '`visual:parity` opens the reference DOM and the rendered HTML at 2600x2400 with device pixel ratio 1. It crops each screenshot to the native canvas and writes the original, reference, current, repeat, side-by-side, overlay, and diff images. The original image is resized to the reference canvas for the comparison. SSIM distortion is auxiliary evidence. It cannot overrule a structural error.',
        },
      ],
    },
  ],
};
