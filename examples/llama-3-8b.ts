/**
 * Llama 3 (8B), authored through the public constructors.
 *
 * The reference motifs: one outer decoder panel, a repeated 32-block panel with
 * a brace and count, both residual additions, RoPE as a side input, the SwiGLU
 * detail, and the four dimension notes plus the native context note.
 */

import type { DiagramDoc } from '../src/index.ts';
import { br, detail, diagram, em, note, operation, residual, stack, swiglu } from '../src/index.ts';

export const llama3_8b: DiagramDoc = diagram({
  id: 'llama-3-8b',
  title: ['Llama 3 (', em('8B'), ')'],
  palette: { title: '#0076ba', accent: '#0076ba', repeat: '#929292' },
  main: [
    stack({
      id: 'decoder',
      tier: 'outer',
      children: [
        operation({ id: 'output-linear', role: 'output', label: ['Linear output layer'] }),
        operation({ id: 'final-norm', role: 'norm', label: ['Final RMSNorm'] }),
        stack({
          id: 'blocks',
          tier: 'repeat',
          repeat: { times: 32 },
          children: [
            residual({
              id: 'ffn-residual',
              children: [
                operation({ id: 'feed-forward', role: 'ffn', label: ['Feed forward'] }),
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
        operation({
          id: 'token-embedding',
          role: 'embedding',
          label: ['Token embedding layer'],
        }),
      ],
    }),
    operation({ id: 'tokenized-text', role: 'io', label: ['Tokenized text'] }),
  ],
  details: [
    detail({
      id: 'ffn-detail',
      anchor: 'feed-forward',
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
    note({
      id: 'vocab-note',
      anchor: 'output-linear',
      position: 'above-right',
      text: ['Vocabulary size of ', em('128k')],
    }),
    note({
      id: 'heads-note',
      anchor: 'attention',
      position: 'above-right',
      align: 'end',
      text: [em('32'), ' heads'],
    }),
    note({
      id: 'hidden-note',
      anchor: 'ffn-detail',
      position: 'below-right',
      align: 'end',
      text: ['Hidden layer', br(), 'dimension of ', em('14,336')],
    }),
    note({
      id: 'embedding-note',
      anchor: 'token-embedding',
      position: 'right',
      text: ['Embedding', br(), 'dimension of ', em('4,096')],
    }),
    note({
      id: 'context-note',
      anchor: 'blocks',
      position: 'left',
      text: ['Native context', br(), em('8,192'), ' tokens'],
    }),
  ],
  entrance: ['Sample input text'],
});
