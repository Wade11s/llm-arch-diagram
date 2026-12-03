/**
 * DeepSeek-V3 (671B), authored through the public constructors.
 *
 * The reference motifs: one outer decoder panel, a repeated 61-block accent
 * panel with a brace and count, both residual additions, partial RoPE as a side
 * input, the MoE body with shared and routed experts and their badges, the
 * SwiGLU detail anchored inside the MoE body, the two left notes, the dimension
 * notes, and the footer list.
 */

import type { DiagramDoc } from '../src/index.ts';
import {
  br,
  detail,
  diagram,
  em,
  moe,
  note,
  operation,
  residual,
  stack,
  swiglu,
} from '../src/index.ts';

export const deepseekV3: DiagramDoc = diagram({
  id: 'deepseek-v3',
  title: ['DeepSeek-V3 (', em('671B'), ')'],
  palette: { title: '#ff644e', accent: '#ee220c', repeat: '#ff968d' },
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
          repeat: { times: 61 },
          children: [
            residual({
              id: 'moe-residual',
              children: [
                operation({ id: 'moe', role: 'moe', label: ['MoE'] }),
                operation({ id: 'norm-2', role: 'norm', label: ['RMSNorm 2'] }),
              ],
            }),
            residual({
              id: 'attention-residual',
              children: [
                operation({
                  id: 'attention',
                  role: 'attention',
                  label: ['Multi-head ', em('latent'), br(), 'attention'],
                  side: { id: 'partial-rope', label: ['Partial RoPE'] },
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
      anchor: 'shared-expert',
      title: ['Feed forward (SwiGLU) module'],
      tone: 'neutral',
      body: swiglu({
        id: 'swiglu',
        input: { id: 'swiglu-input', label: ['Linear layer'] },
        activation: { id: 'swiglu-activation', label: ['SiLU activation'] },
        gate: { id: 'swiglu-gate', label: ['Linear layer'] },
        output: { id: 'swiglu-output', label: ['Linear layer'] },
      }),
    }),
    detail({
      id: 'moe-detail',
      anchor: 'moe',
      title: ['MoE layer'],
      tone: 'accent',
      body: moe({
        id: 'moe-body',
        router: { id: 'moe-router', label: ['Router'] },
        shared: { id: 'shared-expert', label: ['Feed forward'], badge: '1' },
        routed: { id: 'routed-expert', label: ['Feed forward'], badge: '256' },
      }),
    }),
  ],
  notes: [
    note({
      id: 'vocab-note',
      anchor: 'output-linear',
      position: 'above-right',
      text: ['Vocabulary size of ', em('129k')],
    }),
    note({
      id: 'hidden-note',
      anchor: 'ffn-detail',
      position: 'below-right',
      text: ['Intermediate hidden', br(), 'layer dimension of', br(), em('2,048')],
    }),
    note({
      id: 'heads-note',
      anchor: 'attention',
      position: 'right',
      text: [em('128'), ' heads'],
    }),
    note({
      id: 'embedding-note',
      anchor: 'token-embedding',
      position: 'below-right',
      text: ['Embedding', br(), 'dimension of ', em('7,168')],
    }),
    note({
      id: 'context-note',
      anchor: 'blocks',
      position: 'left',
      text: ['YaRN context', br(), em('128k'), ' tokens', br(), em('4k RoPE base')],
    }),
    note({
      id: 'dense-blocks-note',
      anchor: 'token-embedding',
      position: 'below-left',
      text: [
        'First ',
        em('3'),
        ' blocks use',
        br(),
        'dense FFN with',
        br(),
        'hidden size ',
        em('18,432'),
        br(),
        'instead of MoE',
      ],
    }),
    note({
      id: 'savings-note',
      anchor: 'moe-detail',
      position: 'below',
      align: 'end',
      text: [em('Resource savings:')],
      bullets: [
        ['Model size is ', em('671B')],
        ['but only ', em('1 (shared) + 8 experts'), br(), 'active per token'],
        ['only ', em('37B'), ' parameters are active', br(), 'per inference step'],
      ],
    }),
  ],
  entrance: ['Sample input text'],
});
