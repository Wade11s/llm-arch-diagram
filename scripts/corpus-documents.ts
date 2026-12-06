import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { br, checkDiagram, detail, diagram, em, moe, note, operation, renderDiagram, residual, stack, swiglu, verifyHtml } from '../src/index.ts';
import type { DiagramDoc, FlowNode, RichText } from '../src/index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');

interface ElementRow {
  readonly tag: string;
  readonly text: string;
  readonly classes: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly border: number;
  readonly fill?: string;
  readonly stroke?: string;
  readonly ink?: string;
  readonly fontSize?: number;
  readonly weight?: number;
}

interface CensusRow {
  readonly slug: string;
  readonly title: string;
  readonly canvas: { readonly width: number; readonly height: number };
  readonly features: {
    readonly repeat: { readonly present: boolean; readonly labels: readonly string[]; readonly bracePaths: number };
    readonly residuals: number;
    readonly sideInputs: readonly string[];
    readonly detailBodies: readonly string[];
    readonly moe: { readonly present: boolean; readonly badges: readonly string[] };
    readonly noteLanes: readonly string[];
    readonly multiply: { readonly total: number };
  };
}

interface Elements {
  readonly elements: Readonly<Record<string, readonly ElementRow[]>>;
}

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : process.argv[index + 1] ?? fallback;
}

function compact(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function slugId(value: string, fallback: string): string {
  const cleaned = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  return cleaned === '' ? fallback : cleaned;
}

function chroma(hex: string | undefined): number {
  if (hex === undefined || !/^#[0-9a-f]{6}$/i.test(hex)) return 0;
  const value = Number.parseInt(hex.slice(1), 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  return Math.max(...channels) - Math.min(...channels);
}

function luma(hex: string | undefined): number {
  if (hex === undefined || !/^#[0-9a-f]{6}$/i.test(hex)) return 255;
  const value = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * ((value >> 16) & 255) + 0.7152 * ((value >> 8) & 255) + 0.0722 * (value & 255);
}

function mode(values: readonly string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0]))[0]?.[0];
}

function roleOf(text: string, top: boolean): string {
  const value = text.toLowerCase();
  if (/token|\binput\b|prompt/.test(value) && !/embedding/.test(value)) return 'io';
  if (/embedding/.test(value)) return 'embedding';
  if (/norm/.test(value)) return 'norm';
  if (/attention|gqa|mla|mha|dsa|grouped-query|multi-head/.test(value)) return 'attention';
  if (/moe|mixture/.test(value)) return 'moe';
  if (/feed forward|ffn|\bmlp\b/.test(value)) return 'ffn';
  if (top && /output|unembed|lm head|linear/.test(value)) return 'output';
  return 'generic';
}

function shortLabel(text: string, limit = 34): string {
  const value = compact(text);
  if (value.length <= limit) return value;
  const cut = value.slice(0, limit);
  const boundary = cut.lastIndexOf(' ');
  return `${(boundary > 12 ? cut.slice(0, boundary) : cut).trim()}…`;
}

function runsOf(text: string, accent: string, accentWords: readonly string[]): RichText {
  const clean = compact(text);
  const runs: RichText[number][] = [];
  let cursor = 0;
  const words = [...accentWords].filter((word) => word !== '' && clean.includes(word)).sort((first, second) => second.length - first.length);
  if (words.length === 0) return [clean];
  const pattern = new RegExp(`(${words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  for (const match of clean.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) runs.push(clean.slice(cursor, index));
    runs.push({ em: match[1] ?? '' });
    cursor = index + (match[1]?.length ?? 0);
  }
  if (cursor < clean.length) runs.push(clean.slice(cursor));
  return runs.length === 0 ? [clean] : runs;
}

function contains(outer: { x: number; y: number; width: number; height: number }, inner: { x: number; y: number; width: number; height: number }): boolean {
  return inner.x >= outer.x - 2 && inner.y >= outer.y - 2 &&
    inner.x + inner.width <= outer.x + outer.width + 2 &&
    inner.y + inner.height <= outer.y + outer.height + 2;
}

function overlaps(first: { x: number; y: number; width: number; height: number }, second: { x: number; y: number; width: number; height: number }): boolean {
  return first.x < second.x + second.width && second.x < first.x + first.width &&
    first.y < second.y + second.height && second.y < first.y + first.height;
}

function accentWordsOf(elements: readonly ElementRow[]): string[] {
  const words = elements
    .filter((element) => chroma(element.ink) > 40 && element.text !== '' && element.text.length < 24)
    .flatMap((element) => compact(element.text).split(' '));
  return [...new Set(words.filter((word) => /[\d,.]+[kKmMbB]?/.test(word)))].slice(0, 8);
}

function findPanels(elements: readonly ElementRow[]): ElementRow[] {
  return elements.filter((element) =>
    element.text === '' && element.width >= 200 && element.height >= 140 && element.radius >= 8 &&
    !/box|node|badge/i.test(element.classes.join(' ')),
  );
}

function isFlowBox(element: ElementRow): boolean {
  if (element.text === '') return false;
  if (['+', '×', 'x', 'X', 'σ', 'α', 'β', 'Q', 'K', 'V', '·', '...'].includes(element.text)) return false;
  if (element.width > 700 || element.height > 220) return false;
  return element.border > 0 || element.classes.some((name) => /box|node|cell|pill|expert/i.test(name));
}

function nearest<T extends { x: number; y: number; width: number; height: number }>(items: readonly T[], point: { x: number; y: number }): T | undefined {
  return [...items].sort((first, second) => {
    const distance = (rect: T): number => {
      const dx = point.x - (rect.x + rect.width / 2);
      const dy = point.y - (rect.y + rect.height / 2);
      return dx * dx + dy * dy;
    };
    return distance(first) - distance(second);
  })[0];
}

function translate(row: CensusRow, elements: readonly ElementRow[]): DiagramDoc {
  const width = row.canvas.width;
  const height = row.canvas.height;
  const titleElement = elements.find((element) => element.text === row.title) ??
    elements.find((element) => element.classes.some((name) => /title/i.test(name)) && element.text !== '');
  const fills = elements.map((element) => element.fill).filter((fill): fill is string => fill !== undefined && fill !== '#ffffff' && fill !== '#fff');
  const repeatFill = mode(fills.filter((fill) => luma(fill) < 200 && luma(fill) > 100)) ?? '#d5d5d5';
  const accent = mode(elements.map((element) => element.stroke).filter((stroke): stroke is string => stroke !== undefined && chroma(stroke) > 40 && luma(stroke) < 120)) ??
    mode(elements.map((element) => element.ink).filter((ink): ink is string => ink !== undefined && chroma(ink) > 40 && luma(ink) < 120)) ??
    mode(elements.map((element) => element.stroke).filter((stroke): stroke is string => stroke !== undefined && luma(stroke) < 150)) ??
    '#ee220c';
  const titleInk = titleElement?.ink ?? accent;
  const accentWords = accentWordsOf(elements);
  const panels = findPanels(elements);
  const boxes = elements.filter(isFlowBox);

  const centredText = elements.filter((element) =>
    element.text !== '' && (element.fontSize ?? 24) >= 16 && element.width <= 700 && element.height <= 220 &&
    element.text.length >= 2 && !/^[+×xXσaβ·.]+$/.test(element.text) &&
    element.y < height * 0.9,
  );
  const bins = new Map<number, ElementRow[]>();
  for (const element of centredText) {
    const centre = element.x + element.width / 2;
    if (centre < width * 0.15 || centre > width * 0.6) continue;
    const bin = Math.round(centre / 40);
    const entries = bins.get(bin) ?? [];
    entries.push(element);
    bins.set(bin, entries);
  }
  const modal = [...bins.values()].sort((first, second) => second.length - first.length)[0] ?? [];
  const axisCentre = modal.length === 0
    ? width * 0.38
    : modal.reduce((sum, element) => sum + element.x + element.width / 2, 0) / modal.length;

  const axisBoxes = [...boxes, ...centredText].filter((box) => {
    if (box.x < 0 || box.x > width) return false;
    const centre = box.x + box.width / 2;
    if (box.border === 0 && Math.abs(centre - axisCentre) > 120) return false;
    return Math.abs(centre - axisCentre) < 180;
  });
  const mainBoxes = [...new Map(axisBoxes.map((box) => [`${Math.round(box.y / 6)}`, box])).values()]
    .sort((first, second) => first.y - second.y || first.x - second.x);
  if (mainBoxes.length === 0) {
    const fallback = [...boxes].filter((box) => box.border > 0).sort((first, second) => first.y - second.y);
    if (fallback.length === 0) throw new Error('no main boxes');
    mainBoxes.push(...fallback);
  }

  const pluses = elements
    .filter((element) => (element.text === '+' || element.text === '＋') && Math.abs(element.x + element.width / 2 - axisCentre) < 260)
    .sort((first, second) => first.y - second.y);
  const outerPanel = [...panels].sort((first, second) => second.width * second.height - first.width * first.height)[0];
  const repeatPanel = (outerPanel === undefined ? [...panels] : panels.filter((panel) => panel !== outerPanel && contains(outerPanel, panel)))
    .filter((panel) => panel.width >= 280 && panel.height >= 280)
    .sort((first, second) => {
      const foreign = Number(first.fill !== outerPanel?.fill) - Number(second.fill !== outerPanel?.fill);
      return foreign || second.width * second.height - first.width * first.height;
    })[0];

  const topBoxes = mainBoxes.filter((box) => outerPanel === undefined || box.y + box.height < outerPanel.y);
  const insideOuter = mainBoxes.filter((box) => outerPanel !== undefined && contains(outerPanel, box));
  const belowOuter = mainBoxes.filter((box) => outerPanel !== undefined && box.y > outerPanel.y + outerPanel.height);
  const insideRepeat = insideOuter.filter((box) => repeatPanel !== undefined && contains(repeatPanel, box));
  const betweenPanels = insideOuter.filter((box) => repeatPanel !== undefined && !contains(repeatPanel, box));

  const used = new Set<string>([row.slug, 'decoder', 'blocks']);
  const idOf = (text: string, fallback: string): string => {
    const base = slugId(shortLabel(text, 24), fallback);
    let id = base;
    let index = 2;
    while (used.has(id)) {
      id = `${base}-${index}`;
      index += 1;
    }
    used.add(id);
    return id;
  };

  const rects = new Map<string, ElementRow>();
  const makeOperation = (box: ElementRow, fallback: string): FlowNode => {
    const label = runsOf(shortLabel(box.text), accent, accentWords);
    const id = idOf(box.text, fallback);
    rects.set(id, box);
    return operation({
      id,
      role: roleOf(box.text, box === mainBoxes[0]) as never,
      label,
      ...(roleOf(box.text, false) === 'attention' && row.features.sideInputs[0] !== undefined
        ? { side: { id: idOf(`${box.text}-side`, `${box.text}-side`), label: runsOf(shortLabel(row.features.sideInputs[0], 18), accent, accentWords) } }
        : {}),
    }) as FlowNode;
  };

  const blocks: FlowNode[] = [];
  const boundary = (start: number, end: number): ElementRow[] =>
    insideRepeat.filter((box) => box.y > start && box.y < end);
  const groupStart = repeatPanel?.y ?? 0;
  const groupEnd = repeatPanel === undefined ? 0 : repeatPanel.y + repeatPanel.height;
  if (pluses.length > 0) {
    const limits = [groupStart, ...pluses.map((plus) => plus.y), groupEnd];
    for (let index = 0; index < pluses.length; index += 1) {
      const children = boundary(limits[index + 1] ?? groupStart, limits[index + 2] ?? groupEnd)
        .filter((box) => !pluses.some((plus) => box.y >= plus.y - 4 && box.y <= plus.y + plus.height + 4));
      if (children.length === 0) continue;
      const residualId = idOf(`residual-${index + 1}`, `residual-${index + 1}`);
      blocks.push(residual({
        id: residualId,
        children: children.map((box, childIndex) => {
          const built = makeOperation(box, `node-${childIndex + 1}`);
          if (built.kind !== 'operation') throw new Error('operation expected');
          return built;
        }) as never,
      }) as FlowNode);
    }
  }

  const ungrouped = insideRepeat
    .filter((box) => pluses.length === 0 || box.y < (pluses[0]?.y ?? 0) ||
      box.y > (pluses.at(-1)?.y ?? 0) + (pluses.at(-1)?.height ?? 0))
    .filter((box) => !pluses.some((plus) => box.y >= plus.y - 4 && box.y <= plus.y + plus.height + 4));
  const leadingNodes = pluses.length === 0
    ? insideRepeat.map((box, index) => makeOperation(box, `node-${index + 1}`))
    : ungrouped.filter((box) => pluses[0] !== undefined && box.y < pluses[0].y).map((box, index) => makeOperation(box, `lead-${index + 1}`));

  const flowChildren: FlowNode[] = [...leadingNodes, ...blocks];
  if (flowChildren.length === 0) {
    for (const [index, box] of mainBoxes.entries()) flowChildren.push(makeOperation(box, `node-${index + 1}`));
  }

  const repeatLabels = row.features.repeat.labels;
  const repeatDecoration = row.features.repeat.present
    ? {
        ...(row.features.repeat.bracePaths > 0 ? { brace: true } : {}),
        ...(repeatLabels.length > 0 ? { label: (() => { const raw = repeatLabels[0] ?? ''; const match = /^(\d[\d,]*)\s*[×x]$/i.exec(raw); return match === null ? [raw] : [{ em: match[1] ?? '' }, ' ×'] as RichText; })() } : {}),
      }
    : undefined;
  const needsRepeat = repeatDecoration !== undefined && Object.keys(repeatDecoration).length > 0;
  const repeatBound = repeatPanel === undefined ? undefined : repeatPanel;
  const topOutside = repeatBound === undefined
    ? []
    : betweenPanels.filter((box) => box.y < repeatBound.y).map((box, index) => makeOperation(box, `outer-top-${index + 1}`));
  const bottomOutside = repeatBound === undefined
    ? []
    : betweenPanels.filter((box) => box.y > repeatBound.y + repeatBound.height).map((box, index) => makeOperation(box, `outer-bottom-${index + 1}`));
  const repeatStack = needsRepeat
    ? stack({ id: 'blocks', tier: 'repeat', repeat: repeatDecoration as never, children: flowChildren as never })
    : undefined;
  const outerChildren: FlowNode[] = [...topOutside, ...(repeatStack === undefined ? flowChildren : [repeatStack]), ...bottomOutside];

  const topNodes = topBoxes.map((box, index) => makeOperation(box, `top-${index + 1}`));
  const bottomNodes = belowOuter.map((box, index) => makeOperation(box, `bottom-${index + 1}`));
  const main: FlowNode[] = [
    ...topNodes,
    stack({
      id: 'decoder',
      tier: 'outer',
      children: outerChildren as never,
    }) as FlowNode,
    ...bottomNodes,
  ];

  const mainOperations = [...rects.entries()].map(([id, box]) => ({ id, y: box.y, x: box.x, width: box.width, height: box.height }));

  const details = [];
  const detailPanels = panels
    .filter((panel) => panel.x > width * 0.55 && panel.width >= 200)
    .sort((first, second) => first.y - second.y);
  for (const [index, panel] of detailPanels.entries()) {
    const text = compact(elements
      .filter((element) => element.text !== '' && (contains(panel, element) ||
        (element.y >= panel.y - 90 && element.y <= panel.y + 60 && element.x >= panel.x - 40 && element.x <= panel.x + panel.width)))
      .map((element) => element.text)
      .join(' '));
    const title = elements
      .filter((element) => element.text !== '' && (element.weight ?? 0) >= 600 && element.y <= panel.y + 50 && element.y >= panel.y - 80 && element.x >= panel.x - 20)
      .sort((first, second) => first.y - second.y)[0];
    const anchor = [...mainOperations].sort((first, second) => {
      const overlap = (entry: { y: number; height: number }): number =>
        Math.max(0, Math.min(entry.y + entry.height, panel.y + panel.height) - Math.max(entry.y, panel.y));
      return overlap(second) - overlap(first) ||
        Math.abs(second.y - panel.y) - Math.abs(first.y - panel.y);
    })[0];
    if (anchor === undefined) continue;
    const detailId = idOf(title?.text ?? `detail-${index + 1}`, `detail-${index + 1}`);
    const accentTone = chroma(panel.stroke) > 40;

    if (/router|expert/i.test(text) && /moe|mixture/i.test(text)) {
      const badges = row.features.moe.badges;
      details.push(detail({
        id: detailId,
        anchor: anchor.id,
        tone: accentTone ? 'accent' : 'neutral',
        body: moe({
          id: idOf(`${detailId}-body`, `${detailId}-body`),
          router: { id: idOf(`${detailId}-router`, `${detailId}-router`), label: ['Router'] },
          shared: { id: idOf(`${detailId}-shared`, `${detailId}-shared`), label: ['Feed forward'], badge: badges[0] ?? '1' },
          routed: { id: idOf(`${detailId}-routed`, `${detailId}-routed`), label: ['Feed forward'], badge: badges.at(-1) ?? (badges[0] ?? '8') },
        }),
      }));
    } else if (/silu|swiglu|gate/i.test(text) && /linear/i.test(text)) {
      details.push(detail({
        id: detailId,
        anchor: anchor.id,
        tone: accentTone ? 'accent' : 'neutral',
        body: swiglu({
          id: idOf(`${detailId}-body`, `${detailId}-body`),
          input: { id: idOf(`${detailId}-input`, `${detailId}-input`), label: ['Linear layer'] },
          activation: { id: idOf(`${detailId}-activation`, `${detailId}-activation`), label: ['SiLU'] },
          gate: { id: idOf(`${detailId}-gate`, `${detailId}-gate`), label: ['Linear layer'] },
          output: { id: idOf(`${detailId}-output`, `${detailId}-output`), label: ['Linear layer'] },
        }),
      }));
    }
  }

  const detailTexts = new Set(details.map((entry) => entry.title?.[0]).filter((value): value is string => typeof value === 'string'));
  const noteCandidates = elements
    .filter((element) =>
      element.text !== '' && element.border === 0 && (element.fontSize ?? 0) >= 18 && element.ink !== undefined &&
      !/^(sample input text|·+|\+|\u00d7|σ|α|β|q|k|v)$/i.test(element.text) &&
      !detailTexts.has(compact(element.text)) &&
      !/^(linear layer|silu activation|silu|router|feed forward|rmsnorm|scaled dot-product attention|gated delta rule)$/i.test(element.text) &&
      element.text.length >= 3,
    )
    .sort((first, second) => first.y - second.y);
  const notes = [];
  const taken = new Set<string>();
  for (const [index, label] of noteCandidates.entries()) {
    if (notes.length >= 5) break;
    const anchor = nearest(mainOperations, { x: label.x, y: label.y });
    if (anchor === undefined) continue;
    const key = `${Math.round(label.x / 20)}:${Math.round(label.y / 20)}`;
    if (taken.has(key)) continue;
    taken.add(key);
    const position = label.y + label.height < anchor.y
      ? 'above'
      : label.y > anchor.y + anchor.height
        ? 'below'
        : label.x + label.width < anchor.x
          ? 'left'
          : 'right';
    const text = compact(label.text);
    if (text.length > 90) continue;
    notes.push(note({
      id: idOf(`note-${index + 1}`, `note-${index + 1}`),
      anchor: anchor.id,
      position,
      ...(position === 'above' || position === 'below' ? { align: 'center' as const } : {}),
      text: runsOf(text, accent, accentWords),
    }));
  }

  const sample = elements.find((element) => /sample input text/i.test(element.text) && element.border === 0);
  let accepted = diagram({
    id: row.slug,
    title: [shortLabel(row.title, 22)],
    palette: {
      title: titleInk,
      accent,
      repeat: repeatFill,
    },
    ...(sample === undefined ? {} : { entrance: runsOf(compact(sample.text), accent, accentWords) }),
    main: main as never,
    details: [],
    notes: [],
  });
  for (const entry of details) {
    let placed = false;
    const anchors = [entry.anchor, ...mainOperations.map((candidate) => candidate.id)];
    for (const anchor of [...new Set(anchors)]) {
      const next = { ...accepted, details: [...accepted.details, { ...entry, anchor } as (typeof accepted.details)[number]] };
      if (checkDiagram(next).length === 0) {
        accepted = next;
        placed = true;
        break;
      }
    }
    if (!placed) continue;
  }
  for (const entry of notes) {
    const positions = [entry.position, 'above', 'below', 'left', 'right'] as const;
    let placed = false;
    for (const position of [...new Set(positions)]) {
      const next = {
        ...accepted,
        notes: [...accepted.notes, {
          ...entry,
          position,
          ...(position === 'above' || position === 'below' ? { align: 'center' as const } : {}),
        }],
      };
      if (checkDiagram(next).length === 0) {
        accepted = next;
        placed = true;
        break;
      }
    }
    if (!placed) continue;
  }
  return accepted;
}

function repair(doc: DiagramDoc): DiagramDoc {
  let current = doc;
  for (let round = 0; round < 12; round += 1) {
    const diagnostics = checkDiagram(current);
    if (diagnostics.length === 0) return current;
    const codes = new Set(diagnostics.map((diagnostic) => diagnostic.code));
    if (codes.has('text.overflow')) {
      current = {
        ...current,
        main: current.main.map((node) => shorten(node)) as never,
        notes: current.notes.map((entry) => ({ ...entry, ...(entry.text === undefined ? {} : { text: [shortLabel(String(entry.text[0] ?? ''), 40)] }) })),
      };
      if (!codes.has('layout.overlap') && !codes.has('layout.outside-canvas') && !codes.has('connection.crossing') && current.notes.length === 0) {
        continue;
      }
    }
    if (current.notes.length > 0) {
      current = { ...current, notes: current.notes.slice(0, -1) };
      continue;
    }
    if (current.details.length > 0) {
      current = { ...current, details: current.details.slice(0, -1) };
      continue;
    }
    return current;
  }
  return current;
}
function shorten(node: FlowNode): FlowNode {
  if (node.kind === 'operation') {
    const first = node.label[0];
    const text = typeof first === 'string' ? first : '';
    return { ...node, label: [shortLabel(text, 18)] };
  }
  if (node.kind === 'residual') return { ...node, children: node.children.map(shorten) as never };
  return { ...node, children: node.children.map(shorten) as never };
}

const census = JSON.parse(readFileSync(resolve(PACKAGE, option('--census', 'docs/corpus/census.json')), 'utf8')) as { readonly rows: readonly CensusRow[] };
const elementsPath = resolve(PACKAGE, option('--elements', '.pstack/corpus-census/elements.json'));
const outputDir = resolve(PACKAGE, option('--output', 'docs/corpus/documents'));
const htmlDir = resolve(PACKAGE, option('--html', '.pstack/corpus-census/html'));
const selected = option('--samples', '').split(',').filter(Boolean);
const elements = JSON.parse(readFileSync(elementsPath, 'utf8')) as Elements;
if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
if (!existsSync(htmlDir)) mkdirSync(htmlDir, { recursive: true });

const summary: { slug: string; ok: boolean; diagnostics: string[]; findings: string[]; error?: string }[] = [];
for (const row of census.rows) {
  if (selected.length > 0 && !selected.includes(row.slug)) continue;
  const rows = elements.elements[row.slug];
  if (rows === undefined) {
    summary.push({ slug: row.slug, ok: false, diagnostics: ['coverage.no-elements'], findings: [] });
    continue;
  }
  try {
    const built = repair(translate(row, rows));
    const diagnostics = checkDiagram(built);
    const rendered = renderDiagram(built);
    const findings = verifyHtml(rendered.html).diagnostics;
    writeFileSync(join(outputDir, `${row.slug}.json`), `${JSON.stringify(built, null, 2)}\n`);
    writeFileSync(join(htmlDir, `${row.slug}.html`), rendered.html);
    summary.push({
      slug: row.slug,
      ok: diagnostics.length === 0 && findings.length === 0,
      diagnostics: diagnostics.map((diagnostic) => `${diagnostic.code}@${diagnostic.path}`),
      findings: findings.map((finding) => `${finding.code}@${finding.path}`),
    });
  } catch (error) {
    const carried = (error as { readonly diagnostics?: readonly { code: string; path: string }[] }).diagnostics;
    summary.push({
      slug: row.slug,
      ok: false,
      diagnostics: carried?.map((diagnostic) => `${diagnostic.code}@${diagnostic.path}`) ?? [],
      findings: [],
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
const clean = summary.filter((entry) => entry.ok).length;
console.log(JSON.stringify({
  output: outputDir,
  documents: summary.length,
  clean,
  dirty: summary.filter((entry) => !entry.ok).length,
  failures: summary.filter((entry) => !entry.ok).slice(0, 40),
}, null, 2));
