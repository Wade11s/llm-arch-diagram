import { describe, expect, test } from 'bun:test';

import {
  DEFAULT_METRICS,
  DEFAULT_TOKENS,
  advanceOf,
  diagram,
  layoutDiagram,
  metricsFromTokens,
  mixWithWhite,
  operation,
  parseDiagram,
  renderDiagram,
  widthOf,
} from '../src/index.ts';
import type { DiagramDoc, DiagramTokens } from '../src/index.ts';

const PALETTE = { title: '#0076ba', accent: '#ee220c', repeat: '#ff968d' };

function doc(): DiagramDoc {
  return diagram({
    id: 'theme-doc',
    title: ['Theme'],
    palette: PALETTE,
    main: [operation({ id: 'a', role: 'generic', label: ['A'] })],
  });
}

describe('default tokens', () => {
  test('the package table holds the reference paint, type, and lengths', () => {
    expect(DEFAULT_TOKENS).toEqual({
      font: '-apple-system, "Helvetica Neue", Arial, sans-serif',
      ink: '#000000',
      surface: '#ffffff',
      muted: '#F1F4F7',
      onFill: '#FFFFFF',
      panel: { neutral: '#D5D5D5', contrast: '#5E5E5E' },
      stroke: 5,
      radius: { node: 30, panel: 40, badge: 18 },
      type: { title: 105, node: 34, badge: 31, note: 38, small: 29 },
    });
  });

  test('the default type tokens reproduce the default metrics exactly', () => {
    expect(metricsFromTokens(DEFAULT_TOKENS)).toEqual(DEFAULT_METRICS);
  });

  test('mixing toward white is a concrete, deterministic hex value', () => {
    expect(mixWithWhite('#000000', 0.5)).toBe('#808080');
    expect(mixWithWhite('#EB6E00', 0.86)).toBe('#fcebdb');
    expect(mixWithWhite('not-a-colour', 0.5)).toBe('not-a-colour');
  });
});

describe('tokens and geometry', () => {
  test('every paint token paints without moving a rectangle', () => {
    const plain = layoutDiagram(doc());
    const tokens: DiagramTokens = {
      ...DEFAULT_TOKENS,
      ink: '#101820',
      muted: '#FAFAFA',
      radius: { ...DEFAULT_TOKENS.radius, node: 4 },
    };

    expect(metricsFromTokens(tokens)).toEqual(DEFAULT_METRICS);
    expect(JSON.stringify(layoutDiagram(doc(), metricsFromTokens(tokens)))).toBe(
      JSON.stringify(plain),
    );
  });

  test('the stroke token is a geometry token that reaches the panel border', () => {
    const tokens: DiagramTokens = { ...DEFAULT_TOKENS, stroke: 7 };
    const metrics = metricsFromTokens(tokens);

    expect(DEFAULT_METRICS.panel.border).toBe(5);
    expect(metrics.panel.border).toBe(7);
  });

  test('a token table with a smaller node type changes geometry once', () => {
    const tokens: DiagramTokens = {
      ...DEFAULT_TOKENS,
      type: { ...DEFAULT_TOKENS.type, node: 28 },
    };
    const metrics = metricsFromTokens(tokens);

    expect(metrics.type.node).toBe(28);
    expect(metrics.type.line).toBe(33);
    expect(JSON.stringify(layoutDiagram(doc(), metrics))).not.toBe(
      JSON.stringify(layoutDiagram(doc())),
    );
    expect(JSON.stringify(layoutDiagram(doc(), metrics))).toBe(
      JSON.stringify(layoutDiagram(doc(), metrics)),
    );
  });

  test('a caller can supply a whole metrics table', () => {
    const value = renderDiagram(doc(), {
      metrics: { ...DEFAULT_METRICS, type: { ...DEFAULT_METRICS.type, node: 30 } },
    });
    expect(value.placed.nodes.some((node) => node.part.paint === 'box')).toBe(true);
  });

  test('a caller can supply its own token table', () => {
    const tokens: DiagramTokens = { ...DEFAULT_TOKENS, ink: '#112233' };
    expect(renderDiagram(doc(), { tokens }).html).toContain('#112233');
  });
});

describe('text width data', () => {
  test('advances are integers and widths round up from them', () => {
    expect(advanceOf('A')).toBe(648);
    expect(advanceOf('A', 700)).toBe(685);
    expect(advanceOf('')).toBe(0);
    expect(widthOf('A', 22)).toBe(Math.ceil((648 * 22) / 1000));
    expect(Number.isInteger(widthOf('A very wide label', 22))).toBe(true);
  });

  test('an unlisted code point uses the documented fallback', () => {
    expect(advanceOf('\u4e2d')).toBe(1000);
    expect(advanceOf('A\u4e2d')).toBe(648 + 1000);
  });

  test('the live document and its parsed copy measure the same', () => {
    const parsed = parseDiagram(JSON.parse(JSON.stringify(doc())));
    expect(renderDiagram(parsed).html).toBe(renderDiagram(doc()).html);
  });
});
