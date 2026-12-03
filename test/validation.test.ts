import { describe, expect, test } from 'bun:test';

import {
  DiagramError,
  br,
  detail,
  diagram,
  em,
  isNodeId,
  junction,
  moe,
  note,
  operation,
  parseDiagram,
  residual,
  row,
  stack,
  swiglu,
} from '../src/index.ts';
import type {
  DiagramDoc,
  DiagnosticCode,
  NonEmpty,
  Operation,
} from '../src/index.ts';

function expectError(
  run: () => unknown,
  code: DiagnosticCode,
  path: string,
): DiagramError {
  try {
    run();
  } catch (error) {
    if (error instanceof DiagramError) {
      expect(error.code).toBe(code);
      expect(error.path).toBe(path);
      expect(error.diagnostics.length).toBeGreaterThan(0);
      return error;
    }
    throw error;
  }
  throw new Error(`expected ${code} at ${path}`);
}

function op(id: string, label = 'Layer'): Operation {
  return operation({ id, role: 'generic', label: [label] });
}

function minimalDoc(): DiagramDoc {
  return diagram({
    id: 'llama-3-8b',
    title: ['Llama 3 ', em('8B')],
    accent: 'blue',
    width: 960,
    entrance: ['Input tokens', br(), 'Embedding'],
    main: [
      operation({ id: 'input', role: 'io', label: ['Input tokens'] }),
      stack({
        id: 'layers',
        tone: 'contrast',
        repeat: { times: 32 },
        children: [
          operation({
            id: 'attn',
            role: 'attention',
            label: ['Self ', em('attention')],
            side: { id: 'rope', label: ['RoPE'] },
          }),
          junction({ id: 'attn-plus', operator: 'add' }),
          residual({
            id: 'attn-residual',
            children: [operation({ id: 'attn-out', role: 'generic', label: ['Attention out'] })],
          }),
          operation({ id: 'ffn', role: 'ffn', label: ['SwiGLU FFN'], tone: 'emphasis' }),
        ],
      }),
      operation({ id: 'output', role: 'output', label: ['Logits'] }),
    ],
    details: [
      detail({
        id: 'ffn-detail',
        anchor: 'ffn',
        title: ['Feed-forward'],
        tone: 'accent',
        body: swiglu({
          input: ['x'],
          activation: ['SiLU'],
          gate: ['Gate'],
          output: ['Down projection'],
        }),
      }),
    ],
    notes: [note({ id: 'rope-note', anchor: 'attn', place: 'right', text: ['Rotates queries and keys.'] })],
    overrides: {
      ffn: { kind: 'size', width: 240, height: 48 },
      'rope-note': { kind: 'nudge', dx: 8, dy: -4 },
    },
  });
}

function minimalRaw(): Record<string, unknown> {
  return {
    spec: 'atlas-diagram/1',
    id: 'doc',
    title: ['Doc'],
    accent: 'blue',
    main: [{ kind: 'operation', id: 'a', role: 'generic', label: ['A'] }],
  };
}

describe('authoring and parsing', () => {
  test('constructors produce branded ids and parseDiagram round-trips the document', () => {
    const doc = minimalDoc();

    expect(doc.spec).toBe('atlas-diagram/1');
    expect(isNodeId(doc.id)).toBe(true);
    expect(isNodeId(doc.main[1].id)).toBe(true);
    expect(doc.details).toHaveLength(1);
    expect(doc.notes).toHaveLength(1);

    const clone: unknown = JSON.parse(JSON.stringify(doc));
    expect(parseDiagram(clone)).toEqual(doc);
  });

  test('semantic Residual, SwiGLU, and MoE data survive the parser unchanged', () => {
    const doc = diagram({
      id: 'deepseek-v3',
      title: ['DeepSeek', em('V3')],
      accent: 'orange',
      main: [
        operation({ id: 'input', role: 'io', label: ['Input'] }),
        operation({ id: 'experts', role: 'moe', label: ['Routed experts'] }),
      ],
      details: [
        detail({
          id: 'moe-detail',
          anchor: 'experts',
          tone: 'neutral',
          body: moe({
            router: ['Router'],
            shared: { label: ['Shared expert'], badge: 'shared' },
            routed: { label: ['Routed experts'], badge: 'x8' },
          }),
        }),
        detail({
          id: 'swiglu-detail',
          anchor: 'experts',
          tone: 'accent',
          body: swiglu({
            input: ['x'],
            activation: ['SiLU'],
            gate: ['Gate'],
            output: ['Down'],
          }),
        }),
      ],
      notes: [note({ id: 'footer', place: 'footer', bullets: [[em('One')], ['Two']] })],
    });

    const parsed = parseDiagram(JSON.parse(JSON.stringify(doc)));
    expect(parsed).toEqual(doc);
    expect(parsed.details[0].body.kind).toBe('moe');
    expect(parsed.details[1].body.kind).toBe('swiglu');
  });

  test('isNodeId accepts safe ids and rejects path-breaking ids', () => {
    expect(isNodeId('attn.0:rope_x-1')).toBe(true);
    expect(isNodeId('')).toBe(false);
    expect(isNodeId('bad id')).toBe(false);
    expect(isNodeId('-leading')).toBe(false);
    expect(isNodeId(7)).toBe(false);
  });
});

describe('duplicate ids', () => {
  test('constructors reject a duplicate flow id', () => {
    expectError(
      () => diagram({ id: 'doc', title: ['Doc'], accent: 'blue', main: [op('a'), op('a')] }),
      'id.duplicate',
      'main[1].id',
    );
  });

  test('constructors reject a side id that collides with its operation', () => {
    expectError(
      () =>
        diagram({
          id: 'doc',
          title: ['Doc'],
          accent: 'blue',
          main: [
            operation({
              id: 'a',
              role: 'attention',
              label: ['Attention'],
              side: { id: 'a', label: ['Side'] },
            }),
          ],
        }),
      'id.duplicate',
      'main[0].side.id',
    );
  });

  test('parseDiagram rejects duplicates nested under a stack', () => {
    const raw = minimalRaw();
    raw.main = [
      {
        kind: 'stack',
        id: 's',
        tone: 'neutral',
        children: [
          { kind: 'operation', id: 'a', role: 'generic', label: ['A'] },
          { kind: 'operation', id: 'a', role: 'generic', label: ['Again'] },
        ],
      },
    ];

    expectError(() => parseDiagram(raw), 'id.duplicate', 'main[0].children[1].id');
  });
});

describe('anchors and overrides', () => {
  test('constructors reject an unknown detail anchor', () => {
    const body = swiglu({ input: ['x'], activation: ['SiLU'], gate: ['g'], output: ['y'] });
    expectError(
      () =>
        diagram({
          id: 'doc',
          title: ['Doc'],
          accent: 'blue',
          main: [op('a')],
          details: [detail({ id: 'd', anchor: 'ghost', tone: 'neutral', body })],
        }),
      'anchor.unknown',
      'details[0].anchor',
    );
  });

  test('constructors reject an unknown note anchor', () => {
    expectError(
      () =>
        diagram({
          id: 'doc',
          title: ['Doc'],
          accent: 'blue',
          main: [op('a')],
          notes: [note({ id: 'n', anchor: 'ghost', place: 'left', text: ['Note'] })],
        }),
      'anchor.unknown',
      'notes[0].anchor',
    );
  });

  test('constructors reject an unknown override target', () => {
    expectError(
      () =>
        diagram({
          id: 'doc',
          title: ['Doc'],
          accent: 'blue',
          main: [op('a')],
          overrides: { ghost: { kind: 'nudge', dx: 1, dy: 2 } },
        }),
      'override.unknown',
      'overrides.ghost',
    );
  });

  test('parseDiagram rejects unknown anchors and override keys with document paths', () => {
    const anchored = minimalRaw();
    anchored.details = [
      {
        kind: 'detail',
        id: 'd',
        anchor: 'ghost',
        tone: 'neutral',
        body: { kind: 'swiglu', input: ['x'], activation: ['a'], gate: ['g'], output: ['y'] },
      },
    ];
    expectError(() => parseDiagram(anchored), 'anchor.unknown', 'details[0].anchor');

    const overridden = minimalRaw();
    overridden.overrides = { ghost: { kind: 'nudge', dx: 1, dy: 2 } };
    expectError(() => parseDiagram(overridden), 'override.unknown', 'overrides.ghost');
  });

  test('parseDiagram rejects malformed override values', () => {
    const raw = minimalRaw();
    raw.overrides = { a: { kind: 'nudge', dx: '1', dy: 2 } };
    expectError(() => parseDiagram(raw), 'override.invalid', 'overrides.a.dx');
  });
});

describe('repeat counts', () => {
  test('constructors reject a repeat count below 2', () => {
    expectError(
      () =>
        stack({
          id: 's',
          tone: 'neutral',
          repeat: { times: 1 },
          children: [op('a')],
        }),
      'repeat.invalid',
      'repeat.times',
    );
  });

  test('constructors reject a fractional repeat count', () => {
    expectError(
      () =>
        stack({
          id: 's',
          tone: 'neutral',
          repeat: { times: 2.5 },
          children: [op('a')],
        }),
      'repeat.invalid',
      'repeat.times',
    );
  });

  test('parseDiagram addresses the repeat count inside its stack', () => {
    const raw = minimalRaw();
    raw.main = [
      {
        kind: 'stack',
        id: 's',
        tone: 'neutral',
        repeat: { times: 1 },
        children: [{ kind: 'operation', id: 'a', role: 'generic', label: ['A'] }],
      },
    ];
    expectError(() => parseDiagram(raw), 'repeat.invalid', 'main[0].repeat.times');
  });
});

describe('empty children', () => {
  test('constructors reject empty children even when the type is bypassed', () => {
    // @ts-expect-error empty children are rejected at runtime as well as by the type
    expectError(() => residual({ id: 'r', children: [] }), 'children.empty', 'children');

    // @ts-expect-error empty children are rejected at runtime as well as by the type
    expectError(() => row({ id: 'r', children: [] }), 'children.empty', 'children');
  });

  test('parseDiagram rejects an empty main column', () => {
    const raw = minimalRaw();
    raw.main = [];
    expectError(() => parseDiagram(raw), 'children.empty', 'main');
  });

  test('parseDiagram rejects empty row children', () => {
    const raw = minimalRaw();
    raw.main = [{ kind: 'row', id: 'r', children: [] }];
    expectError(() => parseDiagram(raw), 'children.empty', 'main[0].children');
  });
});

describe('rich text', () => {
  test('constructors reject malformed rich text runs', () => {
    // @ts-expect-error an emphasis run needs a string
    expectError(() => operation({ id: 'a', role: 'generic', label: [{ em: 5 }] }), 'rich-text.invalid', 'label[0]');

    // @ts-expect-error a label must be an array of runs
    expectError(() => operation({ id: 'a', role: 'generic', label: 42 }), 'rich-text.invalid', 'label');
  });

  test('parseDiagram rejects malformed rich text at its document path', () => {
    const raw = minimalRaw();
    raw.title = 42;
    expectError(() => parseDiagram(raw), 'rich-text.invalid', 'title');

    const nested = minimalRaw();
    nested.main = [
      { kind: 'operation', id: 'a', role: 'generic', label: ['A', { em: 5 }] },
    ];
    expectError(() => parseDiagram(nested), 'rich-text.invalid', 'main[0].label[1]');
  });
});

describe('parser shape checks', () => {
  test('parseDiagram rejects a wrong spec', () => {
    const raw = minimalRaw();
    raw.spec = 'atlas-diagram/2';
    expectError(() => parseDiagram(raw), 'spec.unsupported', 'spec');
  });

  test('parseDiagram rejects unknown kinds and enums with document paths', () => {
    const unknownKind = minimalRaw();
    unknownKind.main = [{ kind: 'wire', id: 'a' }];
    expectError(() => parseDiagram(unknownKind), 'kind.invalid', 'main[0].kind');

    const badRole = minimalRaw();
    badRole.main = [{ kind: 'operation', id: 'a', role: 'tensor', label: ['A'] }];
    expectError(() => parseDiagram(badRole), 'enum.invalid', 'main[0].role');
  });

  test('parseDiagram rejects malformed ids with the id path', () => {
    const raw = minimalRaw();
    raw.main = [{ kind: 'operation', id: 'bad id', role: 'generic', label: ['A'] }];
    expectError(() => parseDiagram(raw), 'id.invalid', 'main[0].id');
  });

  test('parseDiagram reports missing required fields', () => {
    const raw = minimalRaw();
    delete raw.title;
    expectError(() => parseDiagram(raw), 'field.missing', 'title');
  });

  test('parseDiagram accepts an empty details and notes list', () => {
    const raw = minimalRaw();
    raw.details = [];
    raw.notes = [];
    const doc = parseDiagram(raw);
    expect(doc.details).toEqual([]);
    expect(doc.notes).toEqual([]);
  });

  test('parseDiagram wraps nested body errors without duplicating the path', () => {
    const raw = minimalRaw();
    raw.details = [
      {
        kind: 'detail',
        id: 'd',
        anchor: 'a',
        tone: 'neutral',
        body: {
          kind: 'swiglu',
          input: ['x'],
          activation: [{ em: 5 }],
          gate: ['g'],
          output: ['y'],
        },
      },
    ];
    expectError(
      () => parseDiagram(raw),
      'rich-text.invalid',
      'details[0].body.activation[0]',
    );
  });

  test('NonEmpty is the canonical children type', () => {
    const children: NonEmpty<Operation> = [op('a')];
    expect(children).toHaveLength(1);
  });
});
