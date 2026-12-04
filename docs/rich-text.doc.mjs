export const RICH_TEXT_FUNCTIONS = [
  {
    name: 'em',
    displayName: 'em',
    description: 'Builds one accent emphasis run for a RichText array.',
    props: [],
    params: [
      { name: 'text', type: 'string', description: 'The emphasized text.', required: true },
    ],
    returns: [
      { name: 'run', type: '{ readonly em: string }', description: 'The RichText emphasis run.' },
    ],
    examples: [{ label: 'Emphasis', kind: 'setup', code: `em('128k')` }],
  },
  {
    name: 'br',
    displayName: 'br',
    description: 'Builds a line-break run that ends the current RichText line.',
    props: [],
    params: [],
    returns: [
      { name: 'run', type: '{ readonly br: true }', description: 'The RichText line-break run.' },
    ],
    examples: [{ label: 'Line break', kind: 'setup', code: `br()` }],
  },
];

/** @type {import('@astryxdesign/cli/authoring').ReferenceDoc} */
export default {
  type: 'generic',
  name: 'rich-text',
  title: 'Format rich text',
  description: 'Use em and br to build RichText labels, notes, and bullets.',
  keywords: ['rich text', 'em', 'br', 'emphasis', 'line break'],
  sections: [
    {
      id: 'runs',
      title: 'Build runs',
      content: [
        {
          type: 'prose',
          text: '`em(text)` returns `{ em: text }` and paints that run in the document accent. `br()` returns `{ br: true }` and ends the current line. Use both inside a `RichText` array.',
        },
        {
          type: 'code',
          lang: 'ts',
          code: `const label = ['Masked ', em('grouped-query'), br(), 'attention'];`,
        },
      ],
    },
  ],
};
