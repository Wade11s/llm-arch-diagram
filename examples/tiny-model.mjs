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
          repeat: { brace: true, label: [em('4'), ' ×'] },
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
