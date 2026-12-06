import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  br,
  detail,
  diagram,
  em,
  moe,
  note,
  operation,
  renderDiagram,
  residual,
  stack,
  swiglu,
} from '../src/index.ts';
import type { DiagramDoc } from '../src/index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const args = process.argv.slice(2);
const outputIndex = args.indexOf('--output');
const output = resolve(PACKAGE, outputIndex < 0 ? '.pstack/atlas-component-fidelity/fixtures' : args[outputIndex + 1]);
const palette = { title: '#0076ba', accent: '#ee220c', repeat: '#929292' };
const base = { palette, notes: [] } as const;

const nodes = diagram({
  ...base,
  id: 'fixture-nodes',
  title: ['Nodes'],
  entrance: ['Sample input text'],
  main: [
    operation({ id: 'output', role: 'output', label: ['Linear output layer'] }),
    operation({ id: 'norm', role: 'norm', label: ['RMSNorm'] }),
    operation({ id: 'ffn', role: 'ffn', label: ['Feed forward'] }),
    operation({
      id: 'attention',
      role: 'attention',
      label: ['Masked ', em('grouped-query'), br(), 'attention'],
      side: { id: 'rope', label: ['RoPE'] },
    }),
    operation({ id: 'embedding', role: 'embedding', label: ['Token embedding layer'] }),
    operation({ id: 'input', role: 'io', label: ['Tokenized text'] }),
  ],
});

const residuals = diagram({
  ...base,
  id: 'fixture-residuals',
  title: ['Residuals'],
  main: [
    stack({
      id: 'outer',
      tier: 'outer',
      children: [
        stack({
          id: 'repeat',
          tier: 'repeat',
          repeat: { brace: true, label: [em('32'), ' ×'] },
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
                operation({ id: 'attention', role: 'attention', label: ['Self attention'] }),
                operation({ id: 'norm-1', role: 'norm', label: ['RMSNorm 1'] }),
              ],
            }),
          ],
        }),
      ],
    }),
  ],
});

const swigluFixture = diagram({
  ...base,
  id: 'fixture-swiglu',
  title: ['SwiGLU'],
  main: [operation({ id: 'ffn', role: 'ffn', label: ['Feed forward'] })],
  details: [
    detail({
      id: 'ffn-detail',
      anchor: 'ffn',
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
  ],
  notes: [
    note({
      id: 'hidden',
      anchor: 'ffn-detail',
      position: 'below-right',
      text: ['Hidden layer', br(), 'dimension of ', em('14,336')],
    }),
  ],
});

const moeFixture = diagram({
  ...base,
  id: 'fixture-moe',
  title: ['MoE'],
  main: [operation({ id: 'moe', role: 'moe', label: ['MoE'] })],
  details: [
    detail({
      id: 'moe-detail',
      anchor: 'moe',
      title: ['MoE layer'],
      tone: 'accent',
      body: moe({
        id: 'moe-body',
        router: { id: 'router', label: ['Router'] },
        shared: { id: 'shared', label: ['Feed forward'], badge: '1' },
        routed: { id: 'routed', label: ['Feed forward'], badge: '256' },
      }),
    }),
  ],
  notes: [
    note({
      id: 'savings',
      anchor: 'moe-detail',
      position: 'below',
      align: 'end',
      text: [em('Resource savings:')],
      bullets: [['Model size is ', em('671B')], ['Only ', em('37B'), ' active']],
    }),
  ],
});

export const COMPONENT_FIXTURES: readonly DiagramDoc[] = [nodes, residuals, swigluFixture, moeFixture];

mkdirSync(output, { recursive: true });
const manifest = COMPONENT_FIXTURES.map((doc) => {
  const result = renderDiagram(doc);
  const html = join(output, `${doc.id}.html`);
  writeFileSync(html, result.html);
  return {
    id: doc.id,
    html,
    nodes: result.placed.nodes.length,
    wires: result.placed.wires.length,
    diagnostics: result.diagnostics,
  };
});
writeFileSync(join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify({ output, fixtures: manifest.length }));
