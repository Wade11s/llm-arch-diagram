import { describe, expect, test } from 'bun:test';
import { defineTheme } from '@astryxdesign/core/theme';

import {
  DEFAULT_METRICS,
  DiagramError,
  br,
  checkDiagram,
  detail,
  diagram,
  diagramTheme,
  em,
  layoutDiagram,
  moe,
  note,
  operation,
  parseDiagram,
  renderDiagram,
  stack,
  swiglu,
  tokensFromTheme,
} from '../src/index.ts';
import type { DiagramDoc, DiagramTheme, FlowNode, NonEmpty, RenderedDiagram } from '../src/index.ts';

const PALETTE = { title: '#0076ba', accent: '#ee220c', repeat: '#ff968d' };

const attention = operation({ id: 'attn', role: 'attention', label: ['Self ', em('attention')] });
const ffn = operation({ id: 'ffn', role: 'ffn', label: ['SwiGLU FFN'] });

function doc(
  main: NonEmpty<FlowNode>,
  extra: Partial<Parameters<typeof diagram>[0]> = {},
): DiagramDoc {
  return diagram({
    id: 'probe',
    title: ['Llama 3 ', em('8B')],
    palette: PALETTE,
    main,
    ...extra,
  });
}

function sample(): DiagramDoc {
  return doc([attention, ffn], {
    entrance: ['Sample input text'],
    details: [
      detail({
        id: 'ffn-detail',
        anchor: 'ffn',
        title: ['Feed forward'],
        tone: 'neutral',
        body: swiglu({
          id: 'swiglu',
          input: { id: 'swiglu-input', label: ['x'] },
          activation: { id: 'swiglu-activation', label: ['SiLU activation'] },
          gate: { id: 'swiglu-gate', label: ['Gate'] },
          output: { id: 'swiglu-output', label: ['Down projection'] },
        }),
      }),
    ],
    notes: [
      note({ id: 'heads', anchor: 'attn', position: 'right', text: [em('32'), ' heads'] }),
      note({
        id: 'list',
        anchor: 'ffn-detail',
        position: 'below',
        align: 'end',
        text: ['Resource savings:'],
        bullets: [['One'], ['Two']],
      }),
    ],
  });
}

function rendered(value: DiagramDoc = sample()): RenderedDiagram {
  return renderDiagram(value);
}

describe('standalone document', () => {
  test('renders one standalone HTML file with a node layer and an SVG wire layer', () => {
    const result = rendered();
    const html = result.html;

    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<svg class="atlas-wires"');
    expect(html).toContain('position: absolute');
    expect(html).toContain('data-key="attn"');
    expect(html).toContain('data-key="ffn-detail"');
    expect(html).toContain('atlas-wire--flow');
    expect(html).toContain('atlas-wire--detail');
    expect(html).not.toContain('<link');
    expect(html).not.toContain('<script');
    expect(html).toContain('Sample input text');
    expect(result.diagnostics).toEqual([]);
  });

  test('the document palette paints the title, the emphasis, and the repeat panel', () => {
    const html = rendered().html;

    expect(html).toContain('--atlas-doc-title: #0076ba');
    expect(html).toContain('--atlas-doc-accent: #ee220c');
    expect(html).toContain('--atlas-doc-repeat: #ff968d');
    expect(html).toContain('.atlas-panel--repeat { background: var(--atlas-doc-repeat); }');
    expect(html).toContain('.atlas-text--title { color: var(--atlas-doc-title); }');
    expect(html).toContain('.atlas-node em { font-style: normal; font-weight: inherit; color: var(--atlas-doc-accent); }');
  });

  test('a paint-only theme changes the bytes and not the rectangles', () => {
    const plain = rendered();
    const inkTheme: DiagramTheme = defineTheme({
      name: 'ink',
      extends: diagramTheme,
      tokens: { '--color-text-primary': '#112233', '--color-background-muted': '#ABCDEF' },
    });
    const painted = renderDiagram(sample(), { theme: inkTheme });

    expect(JSON.stringify(painted.placed)).toBe(JSON.stringify(plain.placed));
    expect(painted.html).not.toBe(plain.html);
    expect(painted.html).toContain('#112233');
    expect(painted.html).toContain('#ABCDEF');
    expect(plain.html).not.toContain('#112233');
  });

  test('a type theme changes geometry on purpose', () => {
    const short = doc([operation({ id: 'a', role: 'norm', label: ['A'] })]);
    const plain = renderDiagram(short);
    const bigTheme: DiagramTheme = defineTheme({
      name: 'big',
      extends: diagramTheme,
      tokens: { '--text-large-size': '40px' },
    });
    const big = renderDiagram(short, { theme: bigTheme });

    expect(JSON.stringify(big.placed)).not.toBe(JSON.stringify(plain.placed));
    expect(big.html).toContain('font-size: 40px');
  });

  test('the same document renders identical bytes every time, before and after a JSON round trip', () => {
    const first = rendered();
    const second = rendered();
    const roundTripped = renderDiagram(parseDiagram(JSON.parse(JSON.stringify(sample()))));

    expect(second.html).toBe(first.html);
    expect(roundTripped.html).toBe(first.html);
  });

  test('layout bytes are stable when the theme is passed explicitly', () => {
    const first = renderDiagram(sample(), { tokens: tokensFromTheme() });
    const second = renderDiagram(sample(), { tokens: tokensFromTheme() });
    expect(second.html).toBe(first.html);
  });
});

describe('escaping', () => {
  test('every authored string is escaped at the renderer boundary', () => {
    const hostile = diagram({
      id: 'hostile',
      title: ['<D&>'],
      palette: PALETTE,
      main: [
        operation({
          id: 'evil',
          role: 'generic',
          label: ['<script>alert("x")&\'</script>'],
        }),
      ],
      notes: [note({ id: 'n', anchor: 'evil', position: 'below', text: ['<b>not bold</b>'] })],
    });

    const html = renderDiagram(hostile).html;

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>not bold</b>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;b&gt;not bold&lt;/b&gt;');
    expect(html).toContain('&amp;');
    expect(html).toContain('&quot;');
    expect(html).toContain('&#39;');
    expect(html).toContain('&lt;D&amp;&gt;');
  });

  test('rich text keeps emphasis and line breaks without accepting markup', () => {
    const html = renderDiagram(
      diagram({
        id: 'rich',
        title: ['Rich'],
        palette: PALETTE,
        main: [operation({ id: 'a', role: 'generic', label: ['A ', em('<strong>'), br(), 'B'] })],
      }),
    ).html;

    expect(html).toContain('<em>&lt;strong&gt;</em>');
    expect(html).toContain('<br>');
    expect(html).not.toContain('<strong>');
  });

  test('a bullet list renders escaped items', () => {
    const html = renderDiagram(
      diagram({
        id: 'bullets',
        title: ['Bullets'],
        palette: PALETTE,
        main: [operation({ id: 'a', role: 'generic', label: ['A'] })],
        notes: [
          note({ id: 'n', anchor: 'a', position: 'below', text: ['List'], bullets: [['<x>']] }),
        ],
      }),
    ).html;

    expect(html).toContain('atlas-bullet');
    expect(html).toContain('&lt;x&gt;');
  });
});

describe('rejection', () => {
  test('a document that leaves the canvas throws with the first code and path', () => {
    const bad = doc([
      operation({
        id: 'wide',
        role: 'generic',
        label: [
          'A label that is far too long to fit inside one main column node, which is a thing an author can still get wrong even when the column is wide, and longer still so the natural width crosses the canvas edge',
        ],
      }),
    ]);

    try {
      renderDiagram(bad);
      throw new Error('expected a DiagramError');
    } catch (error) {
      if (!(error instanceof DiagramError)) throw error;
      expect(error.code).toBe('layout.outside-canvas');
      expect(error.path).toBe('main[0]');
      expect(error.diagnostics.length).toBeGreaterThan(0);
    }
  });

  test('checkDiagram reports without throwing so an Agent can repair', () => {
    const bad = doc([
      operation({
        id: 'wide',
        role: 'generic',
        label: [
          'A label that is far too long to fit inside one main column node, which is a thing an author can still get wrong even when the column is wide, and longer still so the natural width crosses the canvas edge',
        ],
      }),
    ]);

    expect(checkDiagram(bad).length).toBeGreaterThan(0);
  });
});

describe('reviewed guarantees', () => {
  test('a two-line title paints with the title line height', () => {
    const html = renderDiagram(
      doc([operation({ id: 'a', role: 'generic', label: ['A'] })], {
        title: ['First', br(), 'Second'],
      }),
    ).html;
    const title = /<div[^>]*data-key="probe#title"[^>]*>/.exec(html)?.[0] ?? '';

    expect(title).toContain(`line-height: ${DEFAULT_METRICS.type.titleLine}px`);
    expect(title).toContain(`height: ${DEFAULT_METRICS.type.titleLine * 2}px`);
  });

  test('a theme token that would break our stylesheet throws before producing HTML', () => {
    const hostile = defineTheme({
      name: 'hostile',
      extends: diagramTheme,
      tokens: { '--color-text-primary': '#000; } .atlas { display: none } /*' },
    });

    try {
      renderDiagram(sample(), { theme: hostile });
      throw new Error('expected a DiagramError');
    } catch (error) {
      if (!(error instanceof DiagramError)) throw error;
      expect(error.code).toBe('field.invalid');
      expect(error.path).toBe('tokens.ink');
    }
  });

  test('a token value supplied directly is guarded the same way', () => {
    const tokens = { ...tokensFromTheme(), ink: 'red\n}' };

    expect(() => renderDiagram(sample(), { tokens })).toThrow(DiagramError);
    expect(() => renderDiagram(sample(), { tokens: { ...tokensFromTheme(), font: 'url(evil)' } })).toThrow(
      DiagramError,
    );
    expect(() =>
      renderDiagram(sample(), { tokens: { ...tokensFromTheme(), ink: 'expression(alert(1))' } }),
    ).toThrow(DiagramError);
    expect(() => renderDiagram(sample(), { tokens: { ...tokensFromTheme(), ink: '  ' } })).toThrow(
      DiagramError,
    );
    expect(() =>
      renderDiagram(sample(), {
        tokens: { ...tokensFromTheme(), panel: { neutral: '</style>', contrast: '#ffffff' } },
      }),
    ).toThrow(DiagramError);
  });

  test('the reference font stack paints through one custom property', () => {
    const html = rendered().html;

    expect(html).toContain('Helvetica Neue');
    expect(html).toContain('font-family: var(--atlas-font)');
    expect(html).toContain('color: var(--atlas-ink)');
  });
});

describe('paint coverage', () => {
  test('every painted placed node appears in the markup exactly once', () => {
    const value = sample();
    const placed = layoutDiagram(value);
    const painted = placed.nodes.filter((node) => node.part.paint !== 'none');
    const html = renderDiagram(value).html;

    for (const node of painted) {
      const key = node.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      expect(html.match(new RegExp(`data-key="${key}"`, 'g'))?.length ?? 0).toBe(1);
    }
  });

  test('a MoE body paints its badges and its ellipsis dots', () => {
    const result = renderDiagram(
      doc([operation({ id: 'experts', role: 'moe', label: ['MoE'] })], {
        details: [
          detail({
            id: 'moe-detail',
            anchor: 'experts',
            tone: 'accent',
            body: moe({
              id: 'moe-body',
              router: { id: 'moe-router', label: ['Router'] },
              shared: { id: 'shared', label: ['Shared'], badge: '1' },
              routed: { id: 'routed', label: ['Routed'], badge: '256' },
            }),
          }),
        ],
      }),
    );
    const html = result.html;

    expect(html).toContain('atlas-badge');
    expect(html).toContain('atlas-ellipsis');
    expect(html).toContain('data-to="moe-body#output"');
    expect(html).toContain('>1<');
    expect(html).toContain('>256<');
    expect((html.match(/class="atlas-node atlas-ellipsis"[\s\S]*?<\/div>/) ?? [''])[0].match(/<i /g)).toHaveLength(3);
    expect(html).toContain('.atlas-ellipsis { justify-content: flex-start; }');
    expect(html).toMatch(/atlas-ellipsis[^>]*gap: 19px/);
  });

  test('a multiply paints its glyph and a repeat paints a brace and a count', () => {
    const html = renderDiagram(
      doc([operation({ id: 'a', role: 'generic', label: ['A'] })], {
        details: [
          detail({
            id: 'd',
            anchor: 'a',
            tone: 'neutral',
            body: swiglu({
              id: 'g',
              input: { id: 'gi', label: ['In'] },
              activation: { id: 'ga', label: ['SiLU'] },
              gate: { id: 'gg', label: ['Gate'] },
              output: { id: 'go', label: ['Out'] },
            }),
          }),
        ],
      }),
    ).html;
    const withStack = renderDiagram(
      diagram({
        id: 'repeat',
        title: ['Repeat'],
        palette: PALETTE,
        main: [
          stack({
            id: 'blocks',
            tier: 'repeat',
            repeat: { times: 32 },
            children: [operation({ id: 'a', role: 'generic', label: ['A'] })],
          }),
        ],
      }),
    ).html;

    expect(html).toContain('>×<');
    expect(withStack).toContain('atlas-brace');
    expect(withStack).toContain('<em>32</em> ×');
    const brace = /<div class="atlas-node atlas-brace"[\s\S]*?<\/div>/.exec(withStack)?.[0] ?? '';
    const path = /<path d="([^"]+)"/.exec(brace)?.[1] ?? '';
    expect(path.match(/C/g)).toHaveLength(3);
    expect(path).not.toContain('Q');
    expect(brace).toContain('width="36" height="121"');
  });

  test('dashed detail panels paint explicit SVG dash rules', () => {
    const value = sample();
    const neutral = rendered(value).html;
    const accent = renderDiagram({
      ...value,
      details: value.details.map((entry) => ({ ...entry, tone: 'accent' as const })),
    }).html;

    expect(neutral).toContain('<rect data-key="ffn-detail"');
    expect(neutral).toContain('stroke-dasharray="13 10"');
    expect(accent).toContain(`stroke="${PALETTE.accent}"`);
    expect(accent).toContain('stroke-dasharray="13 11"');
    expect(neutral).not.toContain('<div class="atlas-node atlas-panel atlas-panel--detail');
  });
});

describe('paint order and text semantics', () => {
  function declaration(sheet: string, selector: string): string {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(sheet);
    return match?.[1] ?? '';
  }

  function layer(html: string, selector: string): number {
    const sheet = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
    const value = /(?:^|;)\s*z-index:\s*(\d+)/.exec(declaration(sheet, selector))?.[1];
    return Number(value);
  }

  test('panels paint behind the wires and every other node paints above them', () => {
    const html = rendered().html;

    expect(layer(html, '.atlas-panel')).toBeLessThan(layer(html, '.atlas-wires'));
    expect(layer(html, '.atlas-wires')).toBeLessThan(layer(html, '.atlas-node'));
    const sheet = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
    expect(declaration(sheet, '.atlas-box')).not.toContain('z-index');
  });

  test('nested panels paint the outer container before the repeat container', () => {
    const html = renderDiagram(doc([
      stack({
        id: 'outer',
        tier: 'outer',
        children: [stack({
          id: 'repeat',
          tier: 'repeat',
          repeat: { times: 2 },
          children: [operation({ id: 'a', role: 'generic', label: ['A'] })],
        })],
      }),
    ])).html;

    expect(html.indexOf('data-key="outer"')).toBeLessThan(html.indexOf('data-key="repeat"'));
  });

  test('the main flow exits above the top container', () => {
    const html = rendered().html;
    expect(html).toContain('data-to="probe#output"');
    expect(html).toContain('marker-end="url(#atlas-arrow-ink)"');
  });

  test('a dotted leader carries no arrowhead while the signal path does', () => {
    const html = rendered().html;
    const paths = html.match(/<path class="atlas-wire[^>]*>/g) ?? [];

    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      const kind = /atlas-wire--(\w+)/.exec(path)?.[1];
      if (kind === 'detail' || kind === 'note') {
        expect(path).not.toContain('marker-end');
      }
    }
    expect(paths.filter((path) => path.includes('marker-end')).length).toBeGreaterThan(0);
  });

  test('the arrow marker is sized in user space and follows the path', () => {
    const html = rendered().html;

    expect(html).toContain('markerUnits="userSpaceOnUse"');
    expect(html).toContain('orient="auto"');
  });

  test('wires and operators use the reference line endings', () => {
    const html = rendered().html;
    const sheet = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));

    expect(declaration(sheet, '.atlas-wire')).toContain('stroke-linecap: butt');
    expect(declaration(sheet, '.atlas-wire')).toContain('stroke-linejoin: miter');
    expect(declaration(sheet, '.atlas-operator')).toContain('line-height: 1');
  });

  test('ordinary boxes use unit line height without flattening attention line pitch', () => {
    const html = rendered().html;
    const ordinary = /<div[^>]*data-key="ffn"[^>]*>/.exec(html)?.[0] ?? '';
    const dark = /<div[^>]*data-key="attn"[^>]*>/.exec(html)?.[0] ?? '';

    expect(ordinary).toContain('line-height: 34px');
    expect(dark).toContain(`line-height: ${DEFAULT_METRICS.type.line}px`);
  });

  test('runs live in one inline wrapper so spaces and br runs keep their meaning', () => {
    const value = doc([
      operation({
        id: 'attn',
        role: 'attention',
        label: ['Masked ', em('grouped-query'), br(), 'attention'],
      }),
    ]);
    const html = renderDiagram(value).html;

    expect(html).toContain(
      '<span class="atlas-runs">Masked <em>grouped-query</em><br>attention</span>',
    );
    const wrapped = layoutDiagram(value).nodes.filter(
      (node) => node.part.paint === 'box' || node.part.paint === 'text',
    );
    expect(html.match(/class="atlas-runs"/g)?.length).toBe(wrapped.length);
  });

  test('the palette reaches a box emphasis run and the title keeps its own colour', () => {
    const html = rendered().html;
    const sheet = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));

    expect(declaration(sheet, '.atlas-node em')).toContain('color: var(--atlas-doc-accent)');
    expect(declaration(sheet, '.atlas-text--title em')).toContain('color: inherit');
  });

  test('the entrance text is painted in ink at the main axis', () => {
    const html = rendered().html;
    const entrance =
      /<div class="atlas-node atlas-text ([^"]*)" data-key="probe#entrance"/.exec(html)?.[1];

    expect(entrance).toBe('atlas-text--ink atlas-align--center');
  });
});
