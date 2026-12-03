/** @type {import('@astryxdesign/cli/authoring').ComponentDoc} */
export default {
  type: 'component',
  name: 'DiagramComponents',
  displayName: 'Diagram Components',
  import: 'atlas-diagram/components/DiagramComponents',
  category: 'Data Visualization',
  group: 'Diagram',
  keywords: ['llm architecture diagram', 'model diagram', 'transformer diagram', 'atlas'],
  usage: {
    description:
      'Pure constructors for LLM architecture diagrams. Build a DiagramDoc from these values, then parse, check, lay out, and render it with the atlas-diagram package. Every label is a `RichText` array: `em(text)` paints one run in the model accent and `br()` starts a new line inside that label.',
    bestPractices: [
      {
        guidance: true,
        description:
          'Describe model semantics with operation, stack, residual, and detail; let the package own placement.',
      },
      {
        guidance: false,
        description:
          'Position nodes by hand or write HTML; use overrides only for a deliberate nudge or size exception.',
      },
    ],
  },
  components: [
    {
      name: 'diagram',
      displayName: 'diagram',
      description:
        'Builds the DiagramDoc every other constructor feeds. It owns the title, accent, main column, details, notes, and overrides.',
      props: [
        { name: 'id', type: 'string', description: 'Stable document id.', required: true },
        {
          name: 'title',
          type: 'RichText',
          description: 'Document title; mix text with em() and br().',
          required: true,
        },
        {
          name: 'accent',
          type: "'blue' | 'orange' | 'green' | 'pink' | 'cyan' | 'red' | 'teal'",
          description: 'The model accent used for emphasis and accent panels.',
          required: true,
        },
        {
          name: 'width',
          type: 'number',
          description:
            'Exact canvas width in pixels; omit it to auto-size. A width narrower than the content does not reflow anything: checkDiagram reports layout.outside-canvas at `width`.',
        },
        {
          name: 'entrance',
          type: 'RichText',
          description: 'Caption under the main column, such as the input prompt label.',
        },
        {
          name: 'main',
          type: 'NonEmpty<FlowNode>',
          description: 'The model column, in visual order from top to bottom.',
          required: true,
        },
        {
          name: 'details',
          type: 'readonly Detail[]',
          description: 'Right-column detail panels.',
          default: '[]',
        },
        {
          name: 'notes',
          type: 'readonly Note[]',
          description: 'Left, right, detail, or footer notes.',
          default: '[]',
        },
        {
          name: 'overrides',
          type: 'Readonly<Record<string, {kind: "nudge" | "size", ...}>>',
          description: 'One nudge or size exception per node id.',
          default: '{}',
        },
      ],
      examples: [
        {
          label: 'A one-node document',
          kind: 'setup',
          code: `diagram({
  id: 'tiny',
  title: ['Tiny model'],
  accent: 'blue',
  main: [operation({id: 'attn', role: 'attention', label: ['Attention']})],
})`,
        },
      ],
    },
    {
      name: 'operation',
      displayName: 'operation',
      description:
        'One semantic operation box in the model column or a detail body. The role classifies the operation and `io` gives the box the taller input/output height; the label is the text you pass.',
      props: [
        { name: 'id', type: 'string', description: 'Stable node id.', required: true },
        {
          name: 'role',
          type: "'io' | 'embedding' | 'norm' | 'attention' | 'ffn' | 'moe' | 'router' | 'output' | 'generic'",
          description: 'What the operation does.',
          required: true,
        },
        { name: 'label', type: 'RichText', description: 'The visible label.', required: true },
        {
          name: 'tone',
          type: "'plain' | 'muted' | 'emphasis'",
          description: 'Paint for the box; emphasis uses the ink fill.',
          default: "'plain'",
        },
        {
          name: 'side',
          type: '{id: string, label: RichText}',
          description: 'A small label placed beside the box, such as RoPE.',
        },
      ],
    },
    {
      name: 'junction',
      displayName: 'junction',
      description: 'A round add or multiply operator that joins two flows.',
      props: [
        { name: 'id', type: 'string', description: 'Stable node id.', required: true },
        {
          name: 'operator',
          type: "'add' | 'multiply'",
          description: 'The drawn glyph.',
          required: true,
        },
      ],
    },
    {
      name: 'row',
      displayName: 'row',
      description: 'Places operations and junctions side by side on one horizontal band.',
      props: [
        { name: 'id', type: 'string', description: 'Stable node id.', required: true },
        {
          name: 'children',
          type: 'NonEmpty<Operation | Junction>',
          description: 'The row members, left to right.',
          required: true,
        },
      ],
    },
    {
      name: 'residual',
      displayName: 'residual',
      description:
        'A residual branch: its plus above the children, and a bypass derived from the bottom child.',
      props: [
        { name: 'id', type: 'string', description: 'Stable node id.', required: true },
        {
          name: 'children',
          type: 'NonEmpty<Operation>',
          description: 'The operations inside the branch.',
          required: true,
        },
      ],
    },
    {
      name: 'stack',
      displayName: 'stack',
      description:
        'A panel around a group of flow nodes, optionally repeated with a brace and a count.',
      props: [
        { name: 'id', type: 'string', description: 'Stable node id.', required: true },
        {
          name: 'tone',
          type: "'neutral' | 'contrast' | 'accent'",
          description: 'The panel fill.',
          required: true,
        },
        {
          name: 'repeat',
          type: '{times: number}',
          description: 'Draw one body, a brace, and the count; times must be at least 2.',
        },
        {
          name: 'children',
          type: 'NonEmpty<FlowNode>',
          description: 'The nodes inside the panel.',
          required: true,
        },
      ],
    },
    {
      name: 'detail',
      displayName: 'detail',
      description:
        'A right-column panel anchored to a main-column node, with a Stack, SwiGLU, or MoE body.',
      props: [
        { name: 'id', type: 'string', description: 'Stable node id.', required: true },
        {
          name: 'anchor',
          type: 'string',
          description:
            'Id of a main-column node or another detail panel this panel explains; a detail cannot anchor itself.',
          required: true,
        },
        { name: 'title', type: 'RichText', description: 'Optional panel title.' },
        {
          name: 'tone',
          type: "'neutral' | 'accent'",
          description: 'The panel fill.',
          required: true,
        },
        {
          name: 'body',
          type: 'Stack | SwiGLU | MoE',
          description: 'What the panel draws.',
          required: true,
        },
      ],
    },
    {
      name: 'note',
      displayName: 'note',
      description: 'A short annotation in the left, right, detail, or footer lane.',
      props: [
        { name: 'id', type: 'string', description: 'Stable node id.', required: true },
        {
          name: 'anchor',
          type: 'string',
          description:
            'Id of the main-column node or detail panel the note points at. Required by the left and right lanes; a detail note may omit it and follows the detail panels; footer needs none.',
        },
        {
          name: 'place',
          type: "'left' | 'right' | 'detail' | 'footer'",
          description: 'The lane the note occupies.',
          required: true,
        },
        {
          name: 'text',
          type: 'RichText',
          description: 'Note text; may contain br() so the note spans several lines.',
        },
        {
          name: 'bullets',
          type: 'NonEmpty<RichText>',
          description: 'Bulleted note text; use text or bullets.',
        },
      ],
    },
    {
      name: 'swiglu',
      displayName: 'swiglu',
      description:
        'A SwiGLU detail body: four boxes around a multiply junction, with the gate branch.',
      props: [
        { name: 'input', type: 'RichText', description: 'The input box label.', required: true },
        {
          name: 'activation',
          type: 'RichText',
          description: 'The activation branch label.',
          required: true,
        },
        { name: 'gate', type: 'RichText', description: 'The gate branch label.', required: true },
        { name: 'output', type: 'RichText', description: 'The output box label.', required: true },
      ],
    },
    {
      name: 'moe',
      displayName: 'moe',
      description:
        'A Mixture-of-Experts detail body: a router, shared and routed experts with badges, an ellipsis, and a sum junction.',
      props: [
        { name: 'router', type: 'RichText', description: 'The router box label.', required: true },
        {
          name: 'shared',
          type: '{label: RichText, badge: string}',
          description: 'The shared-expert box and its badge.',
          required: true,
        },
        {
          name: 'routed',
          type: '{label: RichText, badge: string}',
          description: 'The routed-expert box and its badge.',
          required: true,
        },
      ],
    },
  ],
};
