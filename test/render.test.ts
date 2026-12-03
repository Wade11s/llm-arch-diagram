import { describe, expect, test } from 'bun:test';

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
  swiglu,
  tokensFromTheme,
} from '../src/index.ts';
import {defineTheme} from '@astryxdesign/core/theme';

import type { DiagramDoc, DiagramTheme, NonEmpty, FlowNode, RenderedDiagram } from '../src/index.ts';

const attention = operation({ id: 'attn', role: 'attention', label: ['Self ', em('attention')] });
const ffn = operation({ id: 'ffn', role: 'ffn', label: ['SwiGLU FFN'], tone: 'muted' });

function doc(main: NonEmpty<FlowNode>, extra: Partial<Parameters<typeof diagram>[0]> = {}): DiagramDoc {
  return diagram({
    id: 'llama-3-8b',
    title: ['Llama 3 ', em('8B')],
    accent: 'blue',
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
        tone: 'accent',
        body: swiglu({
          input: ['x'],
          activation: ['SiLU activation'],
          gate: ['Gate'],
          output: ['Down projection'],
        }),
      }),
    ],
    notes: [
      note({ id: 'heads', anchor: 'attn', place: 'left', text: [em('32'), ' heads'] }),
      note({ id: 'footer', place: 'footer', bullets: [[em('One')], ['Two']] }),
    ],
  });
}

function rendered(value: DiagramDoc = sample()): RenderedDiagram {
  return renderDiagram(value);
}

describe('standalone document', () => {
  test('renders one standalone HTML file with an absolute node layer and an SVG wire layer', () => {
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

  test('a paint-only theme changes the bytes and not the rectangles', () => {
    const plain = rendered();
    const inkTheme: DiagramTheme = defineTheme({
      name: 'ink',
      extends: diagramTheme,
      tokens: {'--color-text-primary': '#112233', '--color-data-categorical-blue': '#AA0011'},
    });
    const painted = renderDiagram(sample(), { theme: inkTheme });

    expect(JSON.stringify(painted.placed)).toBe(JSON.stringify(plain.placed));
    expect(painted.html).not.toBe(plain.html);
    expect(painted.html).toContain('#112233');
    expect(painted.html).toContain('#AA0011');
    expect(plain.html).not.toContain('#112233');
  });

  test('a type theme changes geometry on purpose', () => {
    const short = doc([operation({ id: 'a', role: 'generic', label: ['A'] })]);
    const plain = renderDiagram(short);
    const bigTheme: DiagramTheme = defineTheme({
      name: 'big',
      extends: diagramTheme,
      tokens: {'--text-large-size': '30px'},
    });
    const big = renderDiagram(short, { theme: bigTheme });

    expect(JSON.stringify(big.placed)).not.toBe(JSON.stringify(plain.placed));
    expect(big.html).toContain('font-size: 30px');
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
      accent: 'green',
      main: [
        operation({
          id: 'evil',
          role: 'generic',
          label: ['<script>alert("x")&\'</script>'],
        }),
      ],
      notes: [note({ id: 'n', place: 'footer', text: ['<b>not bold</b>'] })],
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
        accent: 'blue',
        main: [
          operation({ id: 'a', role: 'generic', label: ['A ', em('<strong>'), br(), 'B'] }),
        ],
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
        accent: 'blue',
        main: [operation({ id: 'a', role: 'generic', label: ['A'] })],
        notes: [note({ id: 'n', place: 'footer', bullets: [['<x>']] })],
      }),
    ).html;

    expect(html).toContain('atlas-bullet');
    expect(html).toContain('&lt;x&gt;');
  });
});

describe('rejection', () => {
  test('a geometry problem throws with the first code and path', () => {
    const bad = diagram({
      id: 'bad',
      title: ['Bad'],
      accent: 'blue',
      main: [
        operation({
          id: 'wide',
          role: 'generic',
          label: ['A label that is far too long to fit inside one main column node, which is a thing an author can still get wrong even when the column is wide'],
        }),
      ],
    });

    try {
      renderDiagram(bad);
      throw new Error('expected a DiagramError');
    } catch (error) {
      if (!(error instanceof DiagramError)) throw error;
      expect(error.code).toBe('text.overflow');
      expect(error.path).toBe('main[0]');
      expect(error.diagnostics.length).toBeGreaterThan(0);
    }
  });

  test('checkDiagram reports without throwing so an Agent can repair', () => {
    const bad = diagram({
      id: 'bad',
      title: ['Bad'],
      accent: 'blue',
      main: [
        operation({
          id: 'wide',
          role: 'generic',
          label: ['A label that is far too long to fit inside one main column node, which is a thing an author can still get wrong even when the column is wide'],
        }),
      ],
    });

    const diagnostics = checkDiagram(bad);
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(renderDiagram).toBeFunction();
  });
});

describe('reviewed guarantees', () => {
  test('a width below the content width is rejected at the root width path', () => {
    const narrow = doc([operation({ id: 'a', role: 'generic', label: ['A'] })], { width: 640 });

    try {
      renderDiagram(narrow);
      throw new Error('expected a DiagramError');
    } catch (error) {
      if (!(error instanceof DiagramError)) throw error;
      expect(error.code).toBe('layout.outside-canvas');
      expect(error.path).toBe('width');
    }
  });

  test('a two-line title paints with the title line height', () => {
    const html = renderDiagram(doc([operation({ id: 'a', role: 'generic', label: ['A'] })], {
      title: ['First', br(), 'Second'],
    })).html;
    const title = /<div[^>]*data-key="[^"]*#title"[^>]*>/.exec(html)?.[0] ?? '';

    expect(title).toContain(`line-height: ${DEFAULT_METRICS.type.titleLine}px`);
    expect(title).toContain(`height: ${DEFAULT_METRICS.type.titleLine * 2}px`);
  });

  test('the stylesheet writes no unused accent custom property', () => {
    const html = rendered().html;

    expect(html).toContain('--atlas-doc-accent:');
    expect(html).not.toContain('--atlas-accent:');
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
      renderDiagram(sample(), { tokens: { ...tokensFromTheme(), panel: { neutral: '</style>', contrast: '#ffffff' } } }),
    ).toThrow(DiagramError);
  });

  test('the default quoted font stack and normal colour values still render', () => {
    const html = rendered().html;

    expect(html).toContain('"Segoe UI"');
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

  test('a MoE body paints its badges and its ellipsis', () => {
    const html = renderDiagram(
      doc([operation({ id: 'experts', role: 'moe', label: ['MoE'] })], {
        details: [
          detail({
            id: 'moe-detail',
            anchor: 'experts',
            tone: 'neutral',
            body: moe({
              router: ['Router'],
              shared: { label: ['Shared'], badge: 'shared' },
              routed: { label: ['Routed'], badge: 'x8' },
            }),
          }),
        ],
      }),
    ).html;

    expect(html).toContain('atlas-badge');
    expect(html).toContain('atlas-ellipsis');
    expect(html).toContain('>shared<');
    expect(html).toContain('>x8<');
  });

  test('an operator paints its glyph and a brace paints a generated path', () => {
    const html = renderDiagram(
      doc([operation({ id: 'a', role: 'generic', label: ['A'] })], {
        notes: [note({ id: 'n', place: 'left', text: ['N'] })],
        details: [
          detail({
            id: 'd',
            anchor: 'a',
            tone: 'neutral',
            body: swiglu({ input: ['x'], activation: ['SiLU'], gate: ['G'], output: ['O'] }),
          }),
        ],
      }),
    ).html;

    expect(html).toContain('atlas-operator');
    expect(html).toContain('>×<');
    expect(html).toContain('atlas-brace');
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

  test('a dotted leader carries no arrowhead but the signal path does', () => {
    const html = rendered().html;
    const paths = html.match(/<path class="atlas-wire[^>]*>/g) ?? [];

    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      const kind = /atlas-wire--(\w+)/.exec(path)?.[1];
      if (kind === 'detail' || kind === 'note' || kind === 'bus') {
        expect(path).not.toContain('marker-end');
      } else {
        expect(path).toContain('marker-end');
      }
    }
  });

  test('runs live in one block wrapper so spaces and br runs keep their meaning', () => {
    const html = renderDiagram(
      doc([
        operation({
          id: 'attn',
          role: 'attention',
          label: ['Masked ', em('grouped-query'), br(), 'attention'],
        }),
      ]),
    ).html;

    expect(html).toContain(
      '<div class="atlas-runs">Masked <em>grouped-query</em><br>attention</div>',
    );
    const value = layoutDiagram(
      doc([
        operation({
          id: 'attn',
          role: 'attention',
          label: ['Masked ', em('grouped-query'), br(), 'attention'],
        }),
      ]),
    );
    const wrapped = value.nodes.filter(
      (node) => node.part.paint === 'box' || node.part.paint === 'text',
    );
    expect(html.match(/class="atlas-runs"/g)?.length).toBe(wrapped.length);
  });

  test('emphasis takes the model accent and an emphasis fill keeps its own ink', () => {
    const html = rendered().html;
    const sheet = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));

    expect(declaration(sheet, '.atlas-node em')).toContain('color: var(--atlas-doc-accent)');
    expect(declaration(sheet, '.atlas-box--emphasis em')).toContain(
      'color: var(--atlas-doc-accent)',
    );
  });

  test('the entrance text is painted in ink, not in a panel fill', () => {
    const html = rendered().html;
    const entrance = /<div class="atlas-node atlas-text ([^"]*)" data-key="llama-3-8b#entrance"/.exec(
      html,
    )?.[1];

    expect(entrance).toBe('atlas-text--ink atlas-align--center');
  });
});
