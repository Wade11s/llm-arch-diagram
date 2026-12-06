import { describe, expect, test } from 'bun:test';

import {
  DiagramError,
  br,
  detail,
  diagram,
  em,
  isNodeId,
  moe,
  note,
  operation,
  parseDiagram,
  residual,
  stack,
  swiglu,
} from '../src/index.ts';
import type { DiagramDoc, DiagnosticCode, NonEmpty, Operation } from '../src/index.ts';

const PALETTE = { title: '#0076ba', accent: '#ee220c', repeat: '#ff968d' };

function expectError(run: () => unknown, code: DiagnosticCode, path: string): DiagramError {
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

function swigluBody(id = 'swiglu') {
  return swiglu({
    id,
    input: { id: `${id}-input`, label: ['Linear layer'] },
    activation: { id: `${id}-activation`, label: ['SiLU activation'] },
    gate: { id: `${id}-gate`, label: ['Linear layer'] },
    output: { id: `${id}-output`, label: ['Linear layer'] },
  });
}

function moeBody(id = 'moe-body') {
  return moe({
    id,
    router: { id: `${id}-router`, label: ['Router'] },
    shared: { id: `${id}-shared`, label: ['Feed forward'], badge: '1' },
    routed: { id: `${id}-routed`, label: ['Feed forward'], badge: '256' },
  });
}

function minimalDoc(): DiagramDoc {
  return diagram({
    id: 'llama-3-8b',
    title: ['Llama 3 ', em('8B')],
    palette: PALETTE,
    entrance: ['Input tokens', br(), 'Embedding'],
    main: [
      operation({ id: 'input', role: 'io', label: ['Input tokens'] }),
      stack({
        id: 'layers',
        tier: 'repeat',
        repeat: { brace: true, label: [em('32'), ' ×'] },
        children: [
          operation({
            id: 'attn',
            role: 'attention',
            label: ['Self ', em('attention')],
            side: { id: 'rope', label: ['RoPE'] },
          }),
          residual({
            id: 'attn-residual',
            children: [
              operation({ id: 'attn-out', role: 'generic', label: ['Attention out'] }),
              operation({ id: 'norm', role: 'norm', label: ['RMSNorm'] }),
            ],
          }),
          operation({ id: 'ffn', role: 'ffn', label: ['SwiGLU FFN'] }),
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
        body: swigluBody(),
      }),
    ],
    notes: [note({ id: 'rope-note', anchor: 'attn', position: 'right', text: ['Rotates keys.'] })],
  });
}

function minimalRaw(): Record<string, unknown> {
  return {
    spec: 'llm-arch-diagram/2',
    id: 'doc',
    title: ['Doc'],
    palette: PALETTE,
    main: [{ kind: 'operation', id: 'a', role: 'generic', label: ['A'] }],
  };
}

describe('authoring and parsing', () => {
  test('constructors produce branded ids and parseDiagram round-trips the document', () => {
    const doc = minimalDoc();

    expect(doc.spec).toBe('llm-arch-diagram/2');
    expect(isNodeId(doc.id)).toBe(true);
    expect(isNodeId(doc.main[0].id)).toBe(true);
    expect(doc.details).toHaveLength(1);
    expect(doc.notes).toHaveLength(1);
    expect(parseDiagram(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
  });

  test('semantic Residual, SwiGLU, and MoE data survive the parser unchanged', () => {
    const doc = diagram({
      id: 'deepseek-v3',
      title: ['DeepSeek', em('V3')],
      palette: PALETTE,
      main: [operation({ id: 'input', role: 'io', label: ['Input'] }), operation({ id: 'experts', role: 'moe', label: ['MoE'] })],
      details: [
        detail({ id: 'swiglu-detail', anchor: 'experts', tone: 'neutral', body: swigluBody() }),
        detail({ id: 'moe-detail', anchor: 'experts', tone: 'accent', body: moeBody() }),
      ],
      notes: [
        note({ id: 'list', anchor: 'moe-detail', position: 'below', align: 'end', text: ['Savings'], bullets: [['one'], ['two']] }),
      ],
    });

    expect(parseDiagram(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
  });

  test('isNodeId accepts safe ids and rejects path-breaking ids', () => {
    expect(isNodeId('block.0:head_1')).toBe(true);
    expect(isNodeId('0.1')).toBe(true);
    expect(isNodeId('#block')).toBe(false);
    expect(isNodeId('a b')).toBe(false);
    expect(isNodeId('')).toBe(false);
    expect(isNodeId(7)).toBe(false);
  });
});

describe('palette', () => {
  test('a palette colour must be a concrete #rrggbb value', () => {
    expectError(
      () => diagram({ id: 'd', title: ['D'], palette: { ...PALETTE, title: 'blue' }, main: [op('a')] }),
      'field.invalid',
      'palette.title',
    );
    expectError(
      () => diagram({ id: 'd', title: ['D'], palette: { ...PALETTE, accent: '#fff' }, main: [op('a')] }),
      'field.invalid',
      'palette.accent',
    );
    expectError(
      () => diagram({ id: 'd', title: ['D'], palette: { ...PALETTE, repeat: 'rgb(1,2,3)' }, main: [op('a')] }),
      'field.invalid',
      'palette.repeat',
    );
  });

  test('the parser reports a bad palette at its document path', () => {
    const raw = minimalRaw();
    raw.palette = { title: 'blue', accent: '#ee220c', repeat: '#ff968d' };

    expectError(() => parseDiagram(raw), 'field.invalid', 'palette.title');
  });

  test('a missing palette colour is a field error, not a default', () => {
    const raw = minimalRaw();
    raw.palette = { title: '#0076ba', accent: '#ee220c' };

    expectError(() => parseDiagram(raw), 'field.missing', 'palette.repeat');
  });
});

describe('duplicate ids', () => {
  test('constructors reject a duplicate flow id', () => {
    expectError(
      () =>
        diagram({
          id: 'dup',
          title: ['D'],
          palette: PALETTE,
          main: [op('same'), stack({ id: 's', tier: 'outer', children: [op('same')] })],
        }),
      'id.duplicate',
      'main[1].children[0].id',
    );
  });

  test('constructors reject a side id that collides with its operation', () => {
    expectError(
      () =>
        diagram({
          id: 'dup',
          title: ['D'],
          palette: PALETTE,
          main: [
            operation({
              id: 'attn',
              role: 'attention',
              label: ['Attention'],
              side: { id: 'attn', label: ['RoPE'] },
            }),
          ],
        }),
      'id.duplicate',
      'main[0].side.id',
    );
  });

  test('a detail part id that collides with a main node is rejected', () => {
    expectError(
      () =>
        diagram({
          id: 'dup',
          title: ['D'],
          palette: PALETTE,
          main: [operation({ id: 'experts', role: 'moe', label: ['MoE'] })],
          details: [
            detail({
              id: 'moe-detail',
              anchor: 'experts',
              tone: 'accent',
              body: moe({
                id: 'moe-body',
                router: { id: 'experts', label: ['Router'] },
                shared: { id: 'shared', label: ['Feed forward'], badge: '1' },
                routed: { id: 'routed', label: ['Feed forward'], badge: '8' },
              }),
            }),
          ],
        }),
      'id.duplicate',
      'details[0].body.router.id',
    );
  });

  test('a note id that collides with a node is rejected', () => {
    expectError(
      () =>
        diagram({
          id: 'dup',
          title: ['D'],
          palette: PALETTE,
          main: [op('a')],
          notes: [note({ id: 'a', anchor: 'a', position: 'right', text: ['N'] })],
        }),
      'id.duplicate',
      'notes[0].id',
    );
  });
});

describe('anchors', () => {
  test('constructors reject an unknown detail anchor', () => {
    expectError(
      () =>
        diagram({
          id: 'd',
          title: ['D'],
          palette: PALETTE,
          main: [op('a')],
          details: [
            detail({ id: 'detail', anchor: 'missing', tone: 'neutral', body: swigluBody() }),
          ],
        }),
      'anchor.unknown',
      'details[0].anchor',
    );
  });

  test('constructors reject an unknown note anchor', () => {
    expectError(
      () =>
        diagram({
          id: 'd',
          title: ['D'],
          palette: PALETTE,
          main: [op('a')],
          notes: [note({ id: 'n', anchor: 'missing', position: 'below', text: ['N'] })],
        }),
      'anchor.unknown',
      'notes[0].anchor',
    );
  });

  test('a detail cannot anchor itself', () => {
    expectError(
      () =>
        diagram({
          id: 'd',
          title: ['D'],
          palette: PALETTE,
          main: [op('a')],
          details: [
            detail({ id: 'detail', anchor: 'detail', tone: 'neutral', body: swigluBody() }),
          ],
        }),
      'anchor.invalid',
      'details[0].anchor',
    );
  });

  test('a note id is not an anchor target', () => {
    expectError(
      () =>
        diagram({
          id: 'd',
          title: ['D'],
          palette: PALETTE,
          main: [op('a')],
          notes: [
            note({ id: 'first', anchor: 'a', position: 'right', text: ['First'] }),
            note({ id: 'second', anchor: 'first', position: 'below', text: ['Second'] }),
          ],
        }),
      'anchor.unknown',
      'notes[1].anchor',
    );
  });

  test('a detail part and another detail panel are anchor targets', () => {
    const doc = diagram({
      id: 'd',
      title: ['D'],
      palette: PALETTE,
      main: [op('a')],
      details: [
        detail({ id: 'swiglu-detail', anchor: 'moe-body-shared', tone: 'neutral', body: swigluBody() }),
        detail({ id: 'moe-detail', anchor: 'a', tone: 'accent', body: moeBody() }),
      ],
      notes: [note({ id: 'n', anchor: 'swiglu-detail', position: 'below', text: ['N'] })],
    });

    expect(doc.details.map((entry) => String(entry.anchor))).toEqual(['moe-body-shared', 'a']);
  });

  test('the parser reports unknown anchors with their document path', () => {
    const raw = minimalRaw();
    raw.main = [
      {
        kind: 'stack',
        id: 's',
        tier: 'outer',
        children: [{ kind: 'operation', id: 'a', role: 'generic', label: ['A'] }],
      },
    ];
    raw.notes = [{ kind: 'note', id: 'n', anchor: 'ghost', position: 'below', text: ['N'] }];

    expectError(() => parseDiagram(raw), 'anchor.unknown', 'notes[0].anchor');
  });
});

describe('declared kinds', () => {
  test('a free row is no longer a kind', () => {
    const raw = minimalRaw();
    raw.main = [
      {
        kind: 'row',
        id: 'row',
        children: [{ kind: 'operation', id: 'a', role: 'generic', label: ['A'] }],
      },
    ];

    expectError(() => parseDiagram(raw), 'kind.invalid', 'main[0].kind');
  });

  test('a junction is no longer a kind', () => {
    const raw = minimalRaw();
    raw.main = [{ kind: 'junction', id: 'plus', operator: 'add' }];

    expectError(() => parseDiagram(raw), 'kind.invalid', 'main[0].kind');
  });

  test('a stack inside a residual is rejected at its child kind', () => {
    const raw = minimalRaw();
    raw.main = [
      {
        kind: 'residual',
        id: 'res',
        children: [{ kind: 'stack', id: 'inner', tier: 'outer', children: [] }],
      },
    ];

    expectError(() => parseDiagram(raw), 'kind.invalid', 'main[0].children[0].kind');
  });

  test('a direct detail entry must declare kind detail', () => {
    const raw = minimalRaw();
    raw.details = [{ kind: 'note', id: 'd', anchor: 'a', tone: 'neutral', body: moeBody() }];

    expectError(() => parseDiagram(raw), 'kind.invalid', 'details[0].kind');
  });

  test('a direct note entry must declare kind note', () => {
    const raw = minimalRaw();
    raw.notes = [{ kind: 'detail', id: 'n', anchor: 'a', position: 'below', text: ['N'] }];

    expectError(() => parseDiagram(raw), 'kind.invalid', 'notes[0].kind');
  });

  test('an unknown detail body kind is rejected at its body path', () => {
    const raw = minimalRaw();
    raw.details = [{ kind: 'detail', id: 'd', anchor: 'a', tone: 'neutral', body: { kind: 'row' } }];

    expectError(() => parseDiagram(raw), 'kind.invalid', 'details[0].body.kind');
  });
});

describe('repeat decorations', () => {
  test('a repeat needs a brace, a label, or both', () => {
    expectError(
      () => stack({ id: 's', tier: 'repeat', repeat: {}, children: [op('a')] }),
      'repeat.invalid',
      'repeat',
    );
  });

  test('a repeat brace must be a boolean', () => {
    expectError(
      () => stack({ id: 's', tier: 'repeat', repeat: { brace: 'yes' as unknown as boolean }, children: [op('a')] }),
      'field.invalid',
      'repeat.brace',
    );
  });

  test('a count of 1 and a prefix count are legal labels', () => {
    const one = stack({ id: 's', tier: 'repeat', repeat: { label: [em('1'), ' ×'] }, children: [op('a')] });
    const prefix = stack({ id: 't', tier: 'repeat', repeat: { label: ['×2'] }, children: [op('a')] });
    expect(one.repeat?.label).toEqual([{ em: '1' }, ' ×']);
    expect(prefix.repeat?.label).toEqual(['×2']);
  });

  test('a repeat label is one line', () => {
    expectError(
      () => stack({ id: 's', tier: 'repeat', repeat: { label: ['40 ×', br(), 'Layers'] }, children: [op('a')] }),
      'field.invalid',
      'repeat.label',
    );
  });

  test('parseDiagram rejects a multi-line repeat label at its field', () => {
    const raw = minimalRaw();
    raw.main = [
      {
        kind: 'stack',
        id: 's',
        tier: 'repeat',
        repeat: { label: ['40 ×', { br: true }, 'Layers'] },
        children: [{ kind: 'operation', id: 'a', role: 'generic', label: ['A'] }],
      },
    ];

    expectError(() => parseDiagram(raw), 'field.invalid', 'main[0].repeat.label');
  });

  test('parseDiagram addresses an empty repeat inside its stack', () => {
    const raw = minimalRaw();
    raw.main = [
      {
        kind: 'stack',
        id: 's',
        tier: 'repeat',
        repeat: {},
        children: [{ kind: 'operation', id: 'a', role: 'generic', label: ['A'] }],
      },
    ];

    expectError(() => parseDiagram(raw), 'repeat.invalid', 'main[0].repeat');
  });
});

describe('empty children', () => {
  test('constructors reject empty children even when the type is bypassed', () => {
    const empty = [] as unknown as NonEmpty<Operation>;

    expectError(() => residual({ id: 'r', children: empty }), 'children.empty', 'children');
    expectError(() => stack({ id: 's', tier: 'outer', children: empty }), 'children.empty', 'children');
  });

  test('parseDiagram rejects an empty main column', () => {
    const raw = minimalRaw();
    raw.main = [];

    expectError(() => parseDiagram(raw), 'children.empty', 'main');
  });

  test('parseDiagram rejects empty stack children', () => {
    const raw = minimalRaw();
    raw.main = [{ kind: 'stack', id: 's', tier: 'outer', children: [] }];

    expectError(() => parseDiagram(raw), 'children.empty', 'main[0].children');
  });
});

describe('rich text', () => {
  test('constructors reject malformed rich text runs', () => {
    expectError(
      () => operation({ id: 'a', role: 'generic', label: [{ em: '' }] }),
      'rich-text.invalid',
      'label[0]',
    );
    expectError(
      () => operation({ id: 'a', role: 'generic', label: [{} as never] }),
      'rich-text.invalid',
      'label[0]',
    );
    expectError(
      () => operation({ id: 'a', role: 'generic', label: [] }),
      'rich-text.invalid',
      'label',
    );
  });

  test('parseDiagram rejects malformed rich text at its document path', () => {
    const raw = minimalRaw();
    raw.main = [{ kind: 'operation', id: 'a', role: 'generic', label: [{ em: 'A', br: true }] }];

    expectError(() => parseDiagram(raw), 'rich-text.invalid', 'main[0].label[0]');
  });

  test('a note needs text, bullets, or both', () => {
    expectError(
      () => note({ id: 'n', anchor: 'a', position: 'below' } as never),
      'field.missing',
      'text',
    );

    const raw = minimalRaw();
    raw.notes = [{ kind: 'note', id: 'n', anchor: 'a', position: 'below' }];
    expectError(() => parseDiagram(raw), 'field.missing', 'notes[0].text');
  });
});

describe('parser shape checks', () => {
  test('parseDiagram rejects a wrong spec', () => {
    const raw = minimalRaw();
    raw.spec = 'llm-arch-diagram/1';

    expectError(() => parseDiagram(raw), 'spec.unsupported', 'spec');
  });

  test('parseDiagram rejects unknown roles and tiers with document paths', () => {
    const raw = minimalRaw();
    raw.main = [{ kind: 'operation', id: 'a', role: 'chart', label: ['A'] }];
    expectError(() => parseDiagram(raw), 'enum.invalid', 'main[0].role');

    const tier = minimalRaw();
    tier.main = [{ kind: 'stack', id: 's', tier: 'contrast', children: [{ kind: 'operation', id: 'a', role: 'generic', label: ['A'] }] }];
    expectError(() => parseDiagram(tier), 'enum.invalid', 'main[0].tier');
  });

  test('parseDiagram rejects an unknown note position and align', () => {
    const position = minimalRaw();
    position.notes = [{ kind: 'note', id: 'n', anchor: 'a', position: 'footer', text: ['N'] }];
    expectError(() => parseDiagram(position), 'enum.invalid', 'notes[0].position');

    const align = minimalRaw();
    align.notes = [{ kind: 'note', id: 'n', anchor: 'a', position: 'below', align: 'middle', text: ['N'] }];
    expectError(() => parseDiagram(align), 'enum.invalid', 'notes[0].align');
  });

  test('parseDiagram rejects malformed ids with the id path', () => {
    const raw = minimalRaw();
    raw.main = [{ kind: 'operation', id: '#a', role: 'generic', label: ['A'] }];

    expectError(() => parseDiagram(raw), 'id.invalid', 'main[0].id');
  });

  test('parseDiagram reports missing required fields', () => {
    const raw = minimalRaw();
    delete raw.title;

    expectError(() => parseDiagram(raw), 'field.missing', 'title');
  });

  test('parseDiagram accepts an empty details and notes list', () => {
    const doc = parseDiagram({ ...minimalRaw(), details: [], notes: [] });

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
          id: 'g',
          input: { id: 'gi', label: [] },
          activation: { id: 'ga', label: ['SiLU'] },
          gate: { id: 'gg', label: ['Gate'] },
          output: { id: 'go', label: ['Out'] },
        },
      },
    ];

    expectError(() => parseDiagram(raw), 'rich-text.invalid', 'details[0].body.input.label');
  });

  test('empty bullets are a field error, not an empty-children error', () => {
    const raw = minimalRaw();
    raw.notes = [{ kind: 'note', id: 'n', anchor: 'a', position: 'below', bullets: [] }];

    expectError(() => parseDiagram(raw), 'field.invalid', 'notes[0].bullets');
  });

  test('a constructor detail body error keeps its body path prefix', () => {
    expectError(
      () =>
        detail({
          id: 'd',
          anchor: 'a',
          tone: 'neutral',
          body: { kind: 'moe', id: 'm' } as never,
        }),
      'field.invalid',
      'body.router',
    );
  });

  test('parser fields and options read own properties only', () => {
    const inherited = Object.create({ notes: [] }) as Record<string, unknown>;
    Object.assign(inherited, minimalRaw());

    expect(() => parseDiagram(inherited)).not.toThrow();
  });

  test('deeply nested input fails with a stable diagnostic instead of a stack overflow', () => {
    let nested: unknown = { kind: 'operation', id: 'a', role: 'generic', label: ['A'] };
    for (let index = 0; index < 80; index++) {
      nested = {
        kind: 'stack',
        id: `s${index}`,
        tier: 'outer',
        children: [nested],
      };
    }

    let caught: DiagramError | undefined;
    try {
      parseDiagram({ ...minimalRaw(), main: [nested] });
    } catch (error) {
      if (error instanceof DiagramError) caught = error;
    }

    expect(caught?.code).toBe('field.invalid');
    expect(caught?.path.startsWith('main[0]')).toBe(true);
  });

  test('a cyclic input fails with a stable diagnostic instead of recursing forever', () => {
    const cyclic: Record<string, unknown> = { kind: 'operation', id: 'a', role: 'generic', label: ['A'] };
    cyclic.side = cyclic;

    expectError(() => parseDiagram({ ...minimalRaw(), main: [cyclic] }), 'field.invalid', 'main[0].side');
  });
});
