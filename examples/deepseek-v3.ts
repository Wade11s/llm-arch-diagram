/**
 * DeepSeek-V3 (671B), authored through the public constructors.
 *
 * The reference motifs: one outer decoder panel, a repeated 61-block accent
 * panel with a brace and count, both residual additions, partial RoPE as a side
 * input, the MoE body with shared and routed experts and their badges, the
 * SwiGLU detail, the two left notes, the dimension notes, and the footer list.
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
  accent: 'red',
  main: [
    stack({
      id: 'decoder',
      tone: 'neutral',
      children: [
        operation({ id: 'output-linear', role: 'output', label: ['Linear output layer'] }),
        operation({ id: 'final-norm', role: 'norm', label: ['Final RMSNorm'] }),
        stack({
          id: 'blocks',
          tone: 'accent',
          repeat: { times: 61 },
          children: [
            residual({
              id: 'moe-residual',
              children: [
                operation({ id: 'moe', role: 'moe', label: ['MoE'], tone: 'muted' }),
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
                  tone: 'emphasis',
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
      anchor: 'moe',
      title: ['Feed forward (SwiGLU) module'],
      tone: 'neutral',
      body: swiglu({
        input: ['Linear layer'],
        activation: ['SiLU activation'],
        gate: ['Linear layer'],
        output: ['Linear layer'],
      }),
    }),
    detail({
      id: 'moe-detail',
      anchor: 'moe',
      title: ['MoE layer'],
      tone: 'accent',
      body: moe({
        router: ['Router'],
        shared: { label: ['Feed forward'], badge: '1' },
        routed: { label: ['Feed forward'], badge: '256' },
      }),
    }),
  ],
  notes: [
    note({
      id: 'vocab-note',
      anchor: 'output-linear',
      place: 'right',
      text: ['Vocabulary size of ', em('129k')],
    }),
    note({
      id: 'hidden-note',
      anchor: 'ffn-detail',
      place: 'right',
      text: ['Intermediate hidden', br(), 'layer dimension of', br(), em('2,048')],
    }),
    note({
      id: 'heads-note',
      anchor: 'attention',
      place: 'right',
      text: [em('128'), ' heads'],
    }),
    note({
      id: 'embedding-note',
      anchor: 'token-embedding',
      place: 'right',
      text: ['Embedding', br(), 'dimension of ', em('7,168')],
    }),
    note({
      id: 'context-note',
      anchor: 'blocks',
      place: 'left',
      text: ['YaRN context', br(), em('128k'), ' tokens', br(), em('4k RoPE base')],
    }),
    note({
      id: 'dense-blocks-note',
      anchor: 'token-embedding',
      place: 'left',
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
      place: 'footer',
      text: ['Resource savings:'],
      bullets: [
        ['Model size is ', em('671B')],
        ['but only ', em('1 (shared) + 8 experts'), ' active per token'],
        ['only ', em('37B'), ' parameters are active per inference step'],
      ],
    }),
  ],
  overrides: {},
  entrance: ['Sample input text'],
});
