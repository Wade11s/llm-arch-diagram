import { describe, expect, test } from 'bun:test';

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
  resolveThemeTokens,
  tokensFromTheme,
  widthOf,
} from '../src/index.ts';
import type { DiagramDoc, DiagramTheme } from '../src/index.ts';

function doc(): DiagramDoc {
  return diagram({
    id: 'theme-doc',
    title: ['Theme'],
    accent: 'orange',
    main: [operation({ id: 'a', role: 'generic', label: ['A'] })],
  });
}

function cloneTheme(localTokens: Readonly<Record<string, string>>): DiagramTheme {
  return { name: 'clone', extends: 'neutral', localTokens };
}

describe('theme token resolution', () => {
  test('the package theme resolves to literal values in light mode', () => {
    const tokens = tokensFromTheme(diagramTheme);

    expect(tokens.mode).toBe('light');
    expect(tokens.accent).toBe('#0074e2');
    expect(tokens.ink).toBe('#0B1220');
    expect(tokens.palette.blue).toBe('#0171E3');
    expect(tokens.palette.orange).toBe('#EB6E00');
    expect(tokens.type.node).toBe(DEFAULT_METRICS.type.node);
    expect(tokens.font).toContain('Figtree');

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
  });

  test('resolveThemeTokens is the same resolution under the Astryx name', () => {
    expect(resolveThemeTokens(diagramTheme)).toEqual(tokensFromTheme(diagramTheme));
  });

  test('a partial theme falls back instead of failing', () => {
    const tokens = tokensFromTheme({ name: 'partial', localTokens: { '--atlas-ink': '#222222' } });
    expect(tokens.ink).toBe('#222222');
    expect(tokens.surface).toBe('#FFFFFF');
    expect(tokens.palette.blue).toBe('#0171E3');
  });

  test('a var() cycle resolves to the fallback', () => {
    const tokens = tokensFromTheme({
      name: 'cycle',
      localTokens: { '--atlas-ink': 'var(--atlas-ink)' },
    });
    expect(tokens.ink).toBe('#0B1220');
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
  test('every token set paints without moving a rectangle', () => {
    const plain = layoutDiagram(doc());
    const tokens = tokensFromTheme(
      cloneTheme({
        ...diagramTheme.localTokens,
        '--atlas-ink': '#101820',
        '--atlas-accent-orange': '#123456',
        '--atlas-panel-neutral': '#FAFAFA',
        '--atlas-stroke': '5px',
        '--atlas-radius-node': '4px',
      }),
    );

    expect(metricsFromTokens(tokens)).toEqual(DEFAULT_METRICS);
    expect(JSON.stringify(layoutDiagram(doc(), metricsFromTokens(tokens)))).toBe(
      JSON.stringify(plain),
    );
  });

  test('a theme with different type tokens changes geometry once', () => {
    const tokens = tokensFromTheme(
      cloneTheme({ ...diagramTheme.localTokens, '--atlas-type-node': '28px' }),
    );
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
      metrics: { ...DEFAULT_METRICS, type: { ...DEFAULT_METRICS.type, node: 20 } },
    });
    expect(value.placed.nodes.some((node) => node.part.paint === 'box')).toBe(true);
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
