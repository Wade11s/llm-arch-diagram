/** @type {import('@astryxdesign/cli/authoring').ComponentDoc} */
export default {
  type: 'component',
  name: 'DiagramComponents',
  displayName: 'Diagram Components',
  import: 'llm-arch-diagram/components/DiagramComponents',
  category: 'Data Visualization',
  group: 'Diagram',
  keywords: ['llm architecture diagram', 'model diagram', 'transformer diagram', 'atlas'],
  usage: {
    description:
      'Pure constructors for the llm-arch-diagram/2 scene API. Build a DiagramDoc from these values, then parse, check, lay out, and render it with the llm-arch-diagram package. Every label is a `RichText` array. Use `bunx astryx docs rich-text` for the `em(text)` and `br()` signatures.',
    bestPractices: [
      {
        guidance: true,
        description:
          'Name what the model does with operation, stack, residual, and detail. The role table and the measured label decide every size.',
      },
      {
        guidance: true,
        description:
          'Give the document, every node, and every detail part a stable id. Main nodes, stack panels, side boxes, detail panels, and detail parts can be anchors. Note ids and detail body ids are not anchors.',
      },
      {
        guidance: false,
        description:
          'Write a canvas width, a pixel position, HTML, or SVG. The scene API has no width, per-node tone, override, row, or operator escape hatch.',
      },
    ],
  },
  components: [
    {
      name: 'diagram',
      displayName: 'diagram',
      description:
        'Builds the DiagramDoc every other constructor feeds. It owns the title, palette, main column, details, notes, and optional entrance caption.',
      props: [
        { name: 'id', type: 'string', description: 'Stable document id.', required: true },
        {
          name: 'title',
          type: 'RichText',
          description: 'Document title, mixed from text with em() and br().',
          required: true,
        },
        {
          name: 'palette',
          type: '{title: string, accent: string, repeat: string}',
          description:
            'The three document colours, where `title` paints the title, `accent` paints emphasis runs and accent details, and `repeat` fills the repeat tier panel. Ink, the outer grey, and white come from the package token table.',
          required: true,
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
          description: 'Right-band detail panels, in visual order from top to bottom.',
          default: '[]',
        },
        {
          name: 'notes',
          type: 'readonly Note[]',
          description: 'Notes placed around the node each one anchors.',
          default: '[]',
        },
      ],
      examples: [
        {
          label: 'A one-node document',
          kind: 'setup',
          code: `diagram({
  id: 'tiny',
  title: ['Tiny model'],
  palette: {title: '#0076ba', accent: '#0076ba', repeat: '#929292'},
  main: [operation({id: 'attn', role: 'attention', label: ['Attention']})],
})`,
        },
      ],
    },
    {
      name: 'operation',
      displayName: 'operation',
      description:
        'One operation box in the model column. The role picks the natural width band, row height, fill, and type size from the role table. Detail bodies use the part inputs of swiglu and moe instead of accepting operation nodes.',
      props: [
        { name: 'id', type: 'string', description: 'Stable node id.', required: true },
        {
          name: 'role',
          type: "'io' | 'embedding' | 'norm' | 'attention' | 'ffn' | 'moe' | 'router' | 'expert' | 'output' | 'generic' | 'side'",
          description:
            'What the operation does, where `router` and `expert` style the named parts of a MoE detail and `side` styles the box attached by `side`.',
          required: true,
        },
        { name: 'label', type: 'RichText', description: 'The visible label.', required: true },
        {
          name: 'side',
          type: '{id: string, label: RichText}',
          description:
            'A small box attached beside the operation, such as RoPE. Its id joins the document and can be anchored.',
        },
      ],
    },
    {
      name: 'residual',
      displayName: 'residual',
      description:
        'A residual branch. The layout derives the add and the bypass from the adjacent structure, so the author writes only the operations inside the branch.',
      props: [
        { name: 'id', type: 'string', description: 'Stable node id.', required: true },
        {
          name: 'children',
          type: 'NonEmpty<Operation>',
          description: 'The operations inside the branch, in visual order.',
          required: true,
        },
      ],
    },
    {
      name: 'stack',
      displayName: 'stack',
      description:
        'A panel around a group of flow nodes. A repeated stack draws one body with a brace and a count at its lower left.',
      props: [
        { name: 'id', type: 'string', description: 'Stable node id.', required: true },
        {
          name: 'tier',
          type: "'outer' | 'repeat'",
          description:
            'The panel tier, `outer` for the grey panel and `repeat` for the document repeat colour.',
          required: true,
        },
        {
          name: 'repeat',
          type: '{times: number}',
          description: 'Draw one body, a brace, and the count when times is an integer of at least 2.',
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
        'A right-band panel anchored to a placed node, with a SwiGLU or MoE body. Panels fill the band in declaration order, not in anchor order.',
      props: [
        { name: 'id', type: 'string', description: 'Stable node id.', required: true },
        {
          name: 'anchor',
          type: 'string',
          description:
            'Id of the most specific node the detail explains. Use a main operation, stack, side box, another detail panel, or a named part inside a detail. Do not use its own id, a note id, or a detail body id.',
          required: true,
        },
        { name: 'title', type: 'RichText', description: 'Optional panel title.' },
        {
          name: 'tone',
          type: "'neutral' | 'accent'",
          description: '`neutral` draws the dotted detail fill and `accent` draws the accent border.',
          required: true,
        },
        {
          name: 'body',
          type: 'SwiGLU | MoE',
          description: 'What the panel draws, built with `swiglu` or `moe`.',
          required: true,
        },
      ],
    },
    {
      name: 'note',
      displayName: 'note',
      description:
        'A short annotation placed around its anchor. The note measures its own text, avoids earlier notes and painted boxes, and joins the anchor with a leader that has no arrow.',
      props: [
        { name: 'id', type: 'string', description: 'Stable node id.', required: true },
        {
          name: 'anchor',
          type: 'string',
          description: 'Id of the placed node the note points at.',
          required: true,
        },
        {
          name: 'position',
          type: "'above-left' | 'above' | 'above-right' | 'left' | 'right' | 'below-left' | 'below' | 'below-right'",
          description:
            'Where the note sits, either in the lane outside the panel that holds the anchor (`left` and `right`) or against the anchor box (the six `above` and `below` positions).',
          required: true,
        },
        {
          name: 'align',
          type: "'start' | 'center' | 'end'",
          description:
            'Shifts an above or below note along the anchor edge, and right-aligns an `above-right` or `below-right` note when set to `end`. Ignored by left, right, above-left, and below-left.',
        },
        {
          name: 'text',
          type: 'RichText',
          description: 'Note text with optional br() line breaks, used with or without bullets.',
        },
        {
          name: 'bullets',
          type: 'NonEmpty<RichText>',
          description: 'Short lines under the text, each measured and drawn on its own line.',
        },
      ],
    },
    {
      name: 'swiglu',
      displayName: 'swiglu',
      description:
        'A SwiGLU detail body. Input enters from the bottom, the activation and gate branches meet at a multiply, and the output leaves at the top.',
      props: [
        { name: 'id', type: 'string', description: 'Stable body id.', required: true },
        {
          name: 'input',
          type: '{id: string, label: RichText}',
          description: 'The input box at the bottom of the left column.',
          required: true,
        },
        {
          name: 'activation',
          type: '{id: string, label: RichText}',
          description: 'The activation box above the input.',
          required: true,
        },
        {
          name: 'gate',
          type: '{id: string, label: RichText}',
          description: 'The gate box on the right, which feeds the multiply.',
          required: true,
        },
        {
          name: 'output',
          type: '{id: string, label: RichText}',
          description: 'The output box at the top of the left column.',
          required: true,
        },
      ],
    },
    {
      name: 'moe',
      displayName: 'moe',
      description:
        'A Mixture-of-Experts detail body. The router at the bottom fans up into a shared expert and a routed expert, both feed an add above, and badges show the routing counts.',
      props: [
        { name: 'id', type: 'string', description: 'Stable body id.', required: true },
        {
          name: 'router',
          type: '{id: string, label: RichText}',
          description: 'The router box below the experts.',
          required: true,
        },
        {
          name: 'shared',
          type: '{id: string, label: RichText, badge: string}',
          description: 'The shared expert and its badge.',
          required: true,
        },
        {
          name: 'routed',
          type: '{id: string, label: RichText, badge: string}',
          description: 'The routed expert and its badge.',
          required: true,
        },
      ],
    },
  ],
};
