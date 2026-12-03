import {describe, expect, test} from 'bun:test';

import {defineTheme, isDefinedTheme} from '@astryxdesign/core/theme';
import {resolveThemeTokens} from '@astryxdesign/core/theme/tokens';
import {neutralTheme} from '@astryxdesign/theme-neutral';

import {
  DEFAULT_METRICS,
  advanceOf,
  diagram,
  diagramTheme,
  layoutDiagram,
  metricsFromTokens,
  mixWithWhite,
  operation,
  parseDiagram,
  renderDiagram,
  tokensFromTheme,
  widthOf,
} from '../src/index.ts';
import type {Accent, DiagramDoc, DiagramTheme, DiagramTokens} from '../src/index.ts';

function doc(): DiagramDoc {
  return diagram({
    id: 'theme-doc',
    title: ['Theme'],
    accent: 'orange',
    main: [operation({id: 'a', role: 'generic', label: ['A']})],
  });
}

function cloneTheme(tokens: Record<string, string>): DiagramTheme {
  return defineTheme({name: 'clone', extends: neutralTheme, tokens});
}

const ACCENTS: readonly Accent[] = ['blue', 'orange', 'green', 'pink', 'cyan', 'red', 'teal'];

describe('theme token resolution', () => {
  test('the package theme is a real Astryx theme that extends neutral', () => {
    expect(isDefinedTheme(diagramTheme)).toBe(true);
    expect(diagramTheme.name).toBe('atlas-diagram');
    expect(diagramTheme.tokens['--color-text-primary']).toBe('#0B1220');
    expect(diagramTheme.tokens['--text-large-size']).toBe('22px');
  });

  test('tokens are the Astryx resolver values for one explicit mode', () => {
    const resolved = resolveThemeTokens(diagramTheme, {mode: 'light'});
    const tokens = tokensFromTheme();

    expect(tokens.mode).toBe('light');
    expect(tokens.ink).toBe(resolved['--color-text-primary']);
    expect(tokens.surface).toBe(resolved['--color-background-surface']);
    expect(tokens.muted).toBe(resolved['--color-data-gray-1']);
    expect(tokens.onFill).toBe(resolved['--color-on-accent']);
    expect(tokens.accent).toBe(resolved['--color-info']);
    expect(tokens.font).toBe(resolved['--font-family-body']);
    expect(tokens.panel.neutral).toBe(resolved['--color-background-muted']);
    expect(tokens.panel.contrast).toBe(resolved['--color-data-gray-2']);
    expect(tokens.stroke).toBe(3);
    expect(tokens.radius).toEqual({node: 14, panel: 28, badge: 8});
    expect(tokens.type).toEqual({title: 64, node: 22, badge: 18, note: 22, small: 20});

    for (const accent of ACCENTS) {
      expect(tokens.palette[accent]).toBe(resolved[`--color-data-categorical-${accent}`]);
    }
    for (const value of [
      tokens.ink,
      tokens.surface,
      tokens.muted,
      tokens.onFill,
      tokens.accent,
      tokens.panel.neutral,
      tokens.panel.contrast,
      ...Object.values(tokens.palette),
    ]) {
      expect(value.startsWith('#')).toBe(true);
      expect(value.length).toBe(7);
    }
    expect(tokens.font).toContain('Figtree');
  });

  test('the neutral theme resolves to neutral values with no local fallback', () => {
    const tokens = tokensFromTheme(neutralTheme);

    expect(tokens.ink).toBe('#000000');
    expect(tokens.surface).toBe('#ffffff');
    expect(tokens.muted).toBe('#F1F4F7');
    expect(tokens.palette.blue).toBe('#0171E3');
    expect(tokens.stroke).toBe(1);
    expect(tokens.radius).toEqual({node: 12, panel: 28, badge: 10});
    expect(tokens.type).toEqual({title: 42, node: 17, badge: 12, note: 14, small: 14});
  });

  test('a partial theme keeps the neutral values it does not override', () => {
    const tokens = tokensFromTheme(cloneTheme({'--color-text-primary': '#222222'}));

    expect(tokens.ink).toBe('#222222');
    expect(tokens.surface).toBe('#ffffff');
    expect(tokens.palette.blue).toBe('#0171E3');
    expect(tokens.type.node).toBe(17);
  });

  test('a token that references another token resolves through the Astryx resolver', () => {
    const tokens = tokensFromTheme(
      cloneTheme({'--color-info': 'var(--color-data-categorical-teal)'}),
    );

    expect(tokens.accent).toBe('#08A3A3');
  });

  test('a token cycle stays unresolved and the boundary rejects it', () => {
    const cycle = defineTheme({
      name: 'cycle',
      extends: neutralTheme,
      tokens: {'--color-text-primary': 'var(--color-text-primary)'},
    });

    expect(resolveThemeTokens(cycle, {mode: 'light'})['--color-text-primary']).toBe(
      'var(--color-text-primary)',
    );
    expect(() => tokensFromTheme(cycle)).toThrow(/--color-text-primary/);
  });

  test('the default type tokens reproduce the default metrics exactly', () => {
    expect(metricsFromTokens(tokensFromTheme(diagramTheme))).toEqual(DEFAULT_METRICS);
  });

  test('mixing toward white is a concrete, deterministic hex value', () => {
    expect(mixWithWhite('#000000', 0.5)).toBe('#808080');
    expect(mixWithWhite('#EB6E00', 0.86)).toBe('#fcebdb');
    expect(mixWithWhite('not-a-colour', 0.5)).toBe('not-a-colour');
  });
});

describe('theme and geometry', () => {
  test('every paint token paints without moving a rectangle', () => {
    const plain = layoutDiagram(doc());
    const tokens = tokensFromTheme(
      cloneTheme({
        ...diagramTheme.tokens,
        '--color-text-primary': '#101820',
        '--color-data-categorical-orange': '#123456',
        '--color-background-muted': '#FAFAFA',
        '--radius-container': '4px',
      }),
    );

    expect(metricsFromTokens(tokens)).toEqual(DEFAULT_METRICS);
    expect(JSON.stringify(layoutDiagram(doc(), metricsFromTokens(tokens)))).toBe(
      JSON.stringify(plain),
    );
  });

  test('the stroke token is a geometry token that reaches the panel border', () => {
    const tokens = tokensFromTheme(cloneTheme({...diagramTheme.tokens, '--border-width': '5px'}));
    const metrics = metricsFromTokens(tokens);

    expect(DEFAULT_METRICS.panel.border).toBe(3);
    expect(metrics.panel.border).toBe(5);
    expect(metrics.panel.paddingX).toBe(DEFAULT_METRICS.panel.paddingX);
  });

  test('a theme with different type tokens changes geometry once', () => {
    const tokens = tokensFromTheme(cloneTheme({'--text-large-size': '28px'}));
    const metrics = metricsFromTokens(tokens);

    expect(metrics.type.node).toBe(28);
    expect(metrics.type.line).toBe(38);
    expect(JSON.stringify(layoutDiagram(doc(), metrics))).not.toBe(
      JSON.stringify(layoutDiagram(doc())),
    );
    expect(JSON.stringify(layoutDiagram(doc(), metrics))).toBe(
      JSON.stringify(layoutDiagram(doc(), metrics)),
    );
  });

  test('a caller can supply a whole metrics table', () => {
    const value = renderDiagram(doc(), {
      metrics: {...DEFAULT_METRICS, type: {...DEFAULT_METRICS.type, node: 20}},
    });
    expect(value.placed.nodes.some((node) => node.part.paint === 'box')).toBe(true);
  });

  test('a caller can supply an already-resolved token set', () => {
    const tokens: DiagramTokens = {...tokensFromTheme(), ink: '#112233'};
    expect(renderDiagram(doc(), {tokens}).html).toContain('#112233');
  });
});

describe('text width data', () => {
  test('advances are integers and widths round up from them', () => {
    expect(advanceOf('A')).toBe(677);
    expect(advanceOf('A', 700)).toBe(714);
    expect(advanceOf('')).toBe(0);
    expect(widthOf('A', 22)).toBe(Math.ceil((677 * 22) / 1000));
    expect(Number.isInteger(widthOf('A very wide label', 22))).toBe(true);
  });

  test('an unlisted code point uses the documented fallback', () => {
    expect(advanceOf('\u4e2d')).toBe(1000);
    expect(advanceOf('A\u4e2d')).toBe(677 + 1000);
  });

  test('the live document and its parsed copy measure the same', () => {
    const parsed = parseDiagram(JSON.parse(JSON.stringify(doc())));
    expect(renderDiagram(parsed).html).toBe(renderDiagram(doc()).html);
  });
});
