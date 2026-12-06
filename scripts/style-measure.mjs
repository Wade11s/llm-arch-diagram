/**
 * Measure the reference diagrams and write scripts/style-measurements.json.
 *
 * Part 1 reads every reproduction/<slug>/workbuddy__hy4flash*.html statically:
 * one tiny HTML parse, the style blocks, and the inline positions. Part 2 runs
 * scripts/style/measure.py in the shared uv environment and merges the image
 * measurements. `bun run skill:build` renders skills/draw-llm-architecture/
 * references/style.md from the numbers written here, so a number that cannot be
 * measured does not reach the reference.
 *
 * Run: bun run style:measure [--corpus <dir>]
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { corpusRoot } from './corpus.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const TARGET = join(HERE, 'style-measurements.json');
const PYTHON = join(HERE, 'style', 'measure.py');
const CANVAS_WIDTH = 2000;
const SCHEMA = 'llm-arch-diagram.style-measurements/1';
const IMAGE_SAMPLES = 16;
const MIN_SUPPORT = {
  titleFontSize: 40,
  noteFontSize: 30,
  boxBorder: 40,
  boxHeight: 40,
  mainGap: 30,
  bandGap: 12,
  leaderDash: 20,
  panelDepth: 60,
  imageWidth: 8,
  imageTitle: 10,
  imageBoxHeight: 8,
  imageBoxPitch: 8,
};

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index < 0 ? fallback : args[index + 1];
};

const CORPUS = corpusRoot(option, PACKAGE);
const REPRODUCTION = join(CORPUS, 'reproduction');
const IMAGES = join(CORPUS, 'images');

function fail(message) {
  console.error(`style:measure: ${message}`);
  process.exit(1);
}

function read(file) {
  return readFileSync(file, 'utf8');
}

function tokens(html) {
  return [...html.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g)];
}

function attributes(text) {
  const attrs = {};
  for (const match of text.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) attrs[match[1]] = match[2];
  return attrs;
}

const VOID = new Set(['meta', 'br', 'img', 'link', 'input', 'hr']);

function parse(html) {
  const root = { tag: '#root', attrs: {}, children: [], text: '', parent: null };
  const stack = [root];
  let cursor = 0;
  for (const match of tokens(html)) {
    const before = html.slice(cursor, match.index);
    if (before !== '') stack[stack.length - 1].text += before;
    cursor = match.index + match[0].length;
    const [, closing, tag, rawAttrs, selfClosing] = match;
    if (tag === undefined) continue;
    const name = tag.toLowerCase();
    if (closing === '/') {
      for (let index = stack.length - 1; index > 0; index -= 1) {
        if (stack[index].tag === name) {
          stack.length = index;
          break;
        }
      }
      continue;
    }
    const node = { tag: name, attrs: attributes(rawAttrs ?? ''), children: [], text: '', parent: stack[stack.length - 1] };
    node.parent.children.push(node);
    if (selfClosing !== '/' && !VOID.has(name)) stack.push(node);
  }
  return root;
}

function textOf(node) {
  let out = node.text;
  for (const child of node.children) out += textOf(child);
  return out;
}

function compact(text) {
  return text.replace(/\s+/g, '');
}

function collapse(text) {
  return text
    .replace(/&times;/g, '×')
    .replace(/&bull;/g, '•')
    .replace(/&middot;/g, '·')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&[a-z]+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function descendants(node, out = []) {
  for (const child of node.children) {
    out.push(child);
    descendants(child, out);
  }
  return out;
}

function styleBlock(html) {
  const sheets = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1] ?? '');
  const rules = { classes: new Map(), ids: new Map() };
  for (const sheet of sheets) {
    for (const rule of sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const props = properties(rule[2] ?? '');
      for (const selector of (rule[1] ?? '').split(',')) {
        const found = /^([.#])([\w-]+)$/.exec(selector.trim());
        if (found === null) continue;
        const table = found[1] === '#' ? rules.ids : rules.classes;
        table.set(found[2], { ...(table.get(found[2]) ?? {}), ...props });
      }
    }
  }
  return rules;
}

function properties(text) {
  const props = {};
  for (const declaration of text.split(';')) {
    const index = declaration.indexOf(':');
    if (index < 0) continue;
    props[declaration.slice(0, index).trim()] = declaration.slice(index + 1).trim();
  }
  return props;
}

function classes(node) {
  return (node.attrs.class ?? '').split(/\s+/).filter(Boolean);
}

function styleOf(node, rules) {
  const merged = {};
  for (const name of classes(node)) Object.assign(merged, rules.classes.get(name) ?? {});
  if (node.attrs.id !== undefined) Object.assign(merged, rules.ids.get(node.attrs.id) ?? {});
  Object.assign(merged, properties(node.attrs.style ?? ''));
  return merged;
}

function px(value) {
  if (value === undefined) return undefined;
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(String(value).trim());
  return match === null ? undefined : Math.round(Number(match[1]));
}

function colour(value) {
  if (value === undefined) return undefined;
  const match = /#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/.exec(String(value));
  if (match === null) return undefined;
  const hex = match[1];
  const full = hex.length === 3 ? hex.split('').map((char) => char + char).join('') : hex;
  return `#${full.toLowerCase()}`;
}

function strokeWidth(value) {
  return value === undefined ? undefined : svgLength(String(value).split(/[ ,]/)[0]);
}

function borderWidth(value) {
  if (value === undefined) return undefined;
  const match = /(\d+(?:\.\d+)?)px/.exec(String(value));
  return match === null ? undefined : Math.round(Number(match[1]));
}

function chroma(hex) {
  if (hex === undefined) return 0;
  const value = Number.parseInt(hex.slice(1), 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  return Math.max(...channels) - Math.min(...channels);
}

function luma(hex) {
  if (hex === undefined) return 255;
  const value = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * ((value >> 16) & 255) + 0.7152 * ((value >> 8) & 255) + 0.0722 * (value & 255);
}

/**
 * One file's measurements. Every field is optional: a page that does not use a
 * family contributes nothing to it, and the merge records the support.
 */
function measurePage(html) {
  const tree = parse(html);
  const rules = styleBlock(html);
  const all = descendants(tree);
  const meta = all.find((node) => node.tag === 'meta' && node.attrs.name === 'repro-canvas');
  const canvas = /(\d+)x(\d+)/.exec(meta?.attrs.content ?? '');
  const titleNode = all.find((node) => node.tag === 'title');
  const titleText = compact(collapse(textOf(titleNode ?? tree)));

  const measured = all
    .filter((node) => node.tag === 'div' || node.tag === 'span')
    .map((node) => {
      const style = styleOf(node, rules);
      const box = {
        node,
        style,
        text: collapse(textOf(node)),
        left: px(style.left),
        top: px(style.top),
        width: px(style.width),
        height: px(style.height),
        class: classes(node),
      };
      box.radius = style['border-radius'] === undefined ? undefined : parseRadius(style['border-radius'], box.height);
      box.border = borderWidth(style.border ?? style['border-width']);
      box.fill = colour(style.background ?? style['background-color']);
      box.stroke = colour(style.border ?? style['border-color']);
      box.ink = colour(style.color);
      box.fontSize = px(style['font-size']);
      box.weight = style['font-weight'] === undefined ? undefined : Number(style['font-weight']);
      return box;
    });

  const rects = all
    .filter((node) => node.tag === 'rect' && svgLength(node.attrs.width) !== undefined && svgLength(node.attrs.height) !== undefined)
    .map((node) => {
      const inherited = inheritedStroke(node);
      return {
        node,
        style: {},
        text: '',
        left: svgLength(node.attrs.x) ?? 0,
        top: svgLength(node.attrs.y) ?? 0,
        width: svgLength(node.attrs.width),
        height: svgLength(node.attrs.height),
        radius: svgLength(node.attrs.rx),
        border: inherited.width,
        fill: colour(node.attrs.fill ?? inherited.fill),
        stroke: colour(node.attrs.stroke ?? inherited.stroke),
        ink: undefined,
        dashed: (node.attrs['stroke-dasharray'] ?? inherited.dash ?? '') !== '',
        class: [],
      };
    });

  const shapes = [...measured.filter((shape) => shape.left !== undefined && shape.top !== undefined), ...rects];

  const isPlus = (shape) => shape.text === '+' || shape.text === '＋';
  const isMul = (shape) => shape.text === '×' || shape.text === 'x';
  const isBadge = (shape) =>
    shape.class.some((name) => /badge/i.test(name)) ||
    ((shape.width ?? 999) <= 84 &&
      (shape.height ?? 999) <= 84 &&
      luma(shape.fill) < 120 &&
      (shape.weight ?? 0) >= 600 &&
      /^[\d.,]+[kKmM×]?$/.test(shape.text));
  const isTitle = (shape) =>
    shape.text !== '' &&
    (compact(shape.text) === titleText || shape.class.some((name) => /^(title|page-title)$/i.test(name))) &&
    !isPlus(shape) &&
    !isMul(shape);
  const isBox = (shape) =>
    shape.text !== '' &&
    shape.width !== undefined &&
    shape.height !== undefined &&
    !isTitle(shape) &&
    !isPlus(shape) &&
    !isMul(shape) &&
    !isBadge(shape) &&
    (shape.class.some((name) => /^(box|node|cell|boxText|smallBox|smallBoxText|darkbox|graybox)$/i.test(name)) ||
      shape.border !== undefined);

  const panels = shapes.filter(
    (shape) =>
      (shape.radius ?? 0) >= 16 &&
      (shape.width ?? 0) >= 240 &&
      (shape.height ?? 0) >= 180 &&
      shape.text === '' &&
      !shape.class.some((name) => /box|node|badge/i.test(name)),
  );

  const family = new Map();
  for (const shape of shapes) {
    if (isTitle(shape)) family.set(shape, 'title');
    else if (isPlus(shape)) family.set(shape, 'plus');
    else if (isMul(shape)) family.set(shape, 'mul');
    else if (isBadge(shape)) family.set(shape, 'badge');
    else if (panels.includes(shape)) family.set(shape, 'panel');
    else if (isBox(shape)) family.set(shape, 'box');
  }

  const title =
    measured.find((shape) => isTitle(shape) && shape.left !== undefined) ??
    measured.find((shape) => isTitle(shape));
  const boxes = shapes.filter((shape) => family.get(shape) === 'box');
  const main = mainColumn(boxes);
  const panel = containingPanel(panels, main);
  const result = {};

  if (canvas !== null) {
    result.canvasWidth = Number(canvas[1]);
    result.canvasHeight = Number(canvas[2]);
  }
  if (title !== undefined) {
    if (title.fontSize !== undefined) result.titleFontSize = title.fontSize;
    if (title.weight !== undefined) result.titleWeight = title.weight;
    result.accentTitle = chroma(title.ink) >= 32 ? 1 : 0;
  }

  const nodeSizes = boxes.map((shape) => shape.fontSize).filter((value) => value !== undefined);
  if (nodeSizes.length > 0) result.nodeFontSize = mode(nodeSizes);

  for (const name of ['box', 'plus', 'mul', 'badge', 'panel']) {
    const members = shapes.filter((shape) => family.get(shape) === name);
    for (const property of ['border', 'radius', 'height']) {
      const values = members.map((shape) => shape[property]).filter((value) => value !== undefined);
      if (values.length === 0) continue;
      result[`${name}${property[0].toUpperCase()}${property.slice(1)}`] = mode(values);
    }
  }

  if (main.length > 0) {
    const gaps = [];
    for (let index = 1; index < main.length; index += 1) {
      const gap = main[index].top - (main[index - 1].top + main[index - 1].height);
      if (gap >= 0) gaps.push(gap);
    }
    if (gaps.length > 0) result.mainGap = mode(gaps);
  }
  if (panel !== undefined) {
    const right = panel.left + panel.width;
    const bandPanels = panels.filter((shape) => shape.left > right && shape.height >= 120 && shape.width >= 160);
    const edges = bandPanels.length > 0 ? bandPanels.map((shape) => shape.left) : boxes.filter((shape) => shape.left > right).map((shape) => shape.left);
    if (edges.length > 0) {
      const gap = Math.min(...edges) - right;
      if (gap > 0) result.bandGap = gap;
    }
  }
  if (panels.length > 0) {
    result.panelDepth = panels.reduce((depth, shape) => Math.max(depth, containment(panels, shape)), 0);
  }

  const notes = measured.filter(
    (shape) =>
      shape.text !== '' &&
      shape.fontSize !== undefined &&
      shape.left !== undefined &&
      shape !== title &&
      !family.has(shape) &&
      !main.some((box) => overlaps(shape, box)) &&
      !panels.some((entry) => inside(shape, entry)) &&
      !isBadge(shape) &&
      !isPlus(shape) &&
      !isMul(shape),
  );
  if (notes.length > 0) {
    result.noteFontSize = mode(notes.map((shape) => shape.fontSize));
    const weights = notes.map((shape) => shape.weight).filter((value) => value !== undefined);
    if (weights.length > 0) result.noteWeight = mode(weights);
    result.calloutCount = notes.length;
  }

  const dashPairs = all
    .filter((node) => node.tag === 'path' && node.attrs['stroke-dasharray'] !== undefined)
    .map((node) => String(node.attrs['stroke-dasharray']).trim().split(/[ ,]+/).map(Number))
    .filter((pair) => pair.length >= 2 && pair.every((value) => Number.isFinite(value) && value > 0 && value <= 24));
  if (dashPairs.length > 0) {
    result.leaderDash = mode(dashPairs.map((pair) => Math.round(pair[0])));
    result.leaderGap = mode(dashPairs.map((pair) => Math.round(pair[1])));
  }

  const badges = shapes.filter((shape) => family.get(shape) === 'badge');
  if (badges.length > 0 && boxes.length > 0) {
    const offsets = badges.map((badge) => {
      const above = boxes.filter((box) => box.top + box.height <= badge.top + 24);
      const pool = above.length > 0 ? above : boxes;
      const owner = pool
        .map((box) => ({
          box,
          distance: Math.abs(badge.left + badge.width / 2 - (box.left + box.width / 2)) +
            Math.abs(badge.top - (box.top + box.height)),
        }))
        .sort((a, b) => a.distance - b.distance)[0].box;
      return { dx: badge.left - owner.left, dy: badge.top - owner.top };
    });
    result.badgeDx = mode(offsets.map((offset) => offset.dx));
    result.badgeDy = mode(offsets.map((offset) => offset.dy));
  }

  const leafText = all.filter(
    (node) =>
      ['div', 'span', 'b', 'i', 'strong', 'em', 'small'].includes(node.tag) &&
      collapse(textOf(node)) !== '' &&
      !node.children.some((child) => ['div', 'span', 'b', 'i', 'strong', 'em', 'small'].includes(child.tag)),
  );
  const colourOf = (node) => {
    let current = node;
    while (current !== null) {
      const ink = colour(styleOf(current, rules).color);
      if (ink !== undefined) return ink;
      current = current.parent;
    }
    return undefined;
  };
  const boxNodes = new Set(boxes.map((shape) => shape.node));
  const accent = (node) => chroma(colourOf(node)) >= 32;
  result.accentLabel = leafText.filter(
    (node) => accent(node) && ancestors(node).some((entry) => boxNodes.has(entry)),
  ).length;
  result.accentEmphasis = leafText.filter(
    (node) => node !== title?.node && accent(node) && !ancestors(node).some((entry) => boxNodes.has(entry)),
  ).length;
  result.accentBorder = shapes.filter((shape) => chroma(shape.stroke) >= 32).length;
  return result;
}

function ancestors(node) {
  const out = [];
  let current = node.parent;
  while (current !== null) {
    out.push(current);
    current = current.parent;
  }
  return out;
}

function parseRadius(value, height) {
  const text = String(value).trim();
  const percent = /^(\d+(?:\.\d+)?)%$/.exec(text);
  const radius =
    percent === null
      ? px(text.split(/[ /]/)[0])
      : height === undefined
        ? undefined
        : Math.round((Number(percent[1]) / 100) * height);
  if (radius === undefined || height === undefined) return radius;
  return Math.min(radius, Math.round(height / 2));
}

function svgLength(value) {
  if (value === undefined) return undefined;
  const match = /^(-?\d+(?:\.\d+)?)(?:px)?$/.exec(String(value).trim());
  return match === null ? undefined : Math.round(Number(match[1]));
}

function inheritedStroke(node) {
  let current = node;
  while (current !== null) {
    const width = strokeWidth(current.attrs['stroke-width']);
    const fill = current.attrs.fill;
    const stroke = current.attrs.stroke;
    const dash = current.attrs['stroke-dasharray'];
    if (width !== undefined || fill !== undefined || stroke !== undefined || dash !== undefined) {
      return {
        width: width ?? (current.parent === null ? undefined : inheritedStroke(current.parent).width),
        fill: fill ?? (current.parent === null ? undefined : inheritedStroke(current.parent).fill),
        stroke: stroke ?? (current.parent === null ? undefined : inheritedStroke(current.parent).stroke),
        dash: dash ?? (current.parent === null ? undefined : inheritedStroke(current.parent).dash),
      };
    }
    current = current.parent;
  }
  return { width: undefined, fill: undefined, stroke: undefined, dash: undefined };
}

function inside(shape, panel) {
  return (
    shape.left >= panel.left &&
    shape.top >= panel.top &&
    shape.left + shape.width <= panel.left + panel.width + 1 &&
    shape.top + shape.height <= panel.top + panel.height + 1
  );
}

function overlaps(shape, panel) {
  return (
    shape.left < panel.left + panel.width &&
    panel.left < shape.left + shape.width &&
    shape.top < panel.top + panel.height &&
    panel.top < shape.top + shape.height
  );
}

function containment(panels, shape) {
  const seen = new Set([shape]);
  let depth = 1;
  let current = shape;
  for (;;) {
    const parent = panels.find((panel) => !seen.has(panel) && inside(current, panel));
    if (parent === undefined) return depth;
    seen.add(parent);
    depth += 1;
    current = parent;
  }
}

function containingPanel(panels, boxes) {
  const best = panels
    .map((panel) => ({ panel, count: boxes.filter((box) => inside(box, panel)).length }))
    .sort((a, b) => b.count - a.count)[0];
  return best !== undefined && best.count > 0 ? best.panel : undefined;
}

function mainColumn(boxes) {
  const usable = boxes.filter((box) => box.left !== undefined && box.top !== undefined);
  if (usable.length === 0) return [];
  const centres = usable.map((box) => box.left + box.width / 2).sort((a, b) => a - b);
  const centre = centres[Math.floor(centres.length / 2)];
  const column = usable.filter((box) => Math.abs(box.left + box.width / 2 - centre) <= 0.12 * CANVAS_WIDTH);
  return column.sort((a, b) => a.top - b.top);
}

function mode(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best;
  let bestCount = -1;
  for (const [value, count] of counts) {
    if (count > bestCount || (count === bestCount && value < best)) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

function percentile(sorted, share) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * share)));
  return sorted[index];
}

function pool(values, unit, frame) {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return {
    n: sorted.length,
    mode: mode(sorted),
    min: sorted[0],
    p25: percentile(sorted, 0.25),
    p75: percentile(sorted, 0.75),
    max: sorted[sorted.length - 1],
    unit,
    frame,
  };
}

function files() {
  const out = [];
  for (const slug of readdirSync(REPRODUCTION).sort()) {
    let names;
    try {
      names = readdirSync(join(REPRODUCTION, slug));
    } catch {
      continue;
    }
    const name = names.filter((entry) => /^workbuddy__hy4flash.*\.html$/.test(entry)).sort()[0];
    if (name === undefined) continue;
    out.push({ slug, file: join(REPRODUCTION, slug, name) });
  }
  return out;
}

function measureHtml(pages) {
  const values = new Map();
  const slugs = [];
  for (const page of pages) {
    if (args.includes('--verbose')) console.error(`style:measure: ${page.slug}`);
    const measured = measurePage(read(page.file));
    if (args.includes('--verbose') && measured.titleFontSize === undefined) {
      console.error(`style:measure: no title in ${page.slug}`);
    }
    slugs.push({ slug: page.slug, height: measured.canvasHeight, titleFontSize: measured.titleFontSize });
    for (const [key, value] of Object.entries(measured)) {
      if (value === undefined || Number.isNaN(value)) continue;
      if (!values.has(key)) values.set(key, []);
      values.get(key).push(value);
    }
  }
  return { values, slugs };
}

function measureImages() {
  if (!existsSync(IMAGES)) fail(`no images directory at ${IMAGES}`);
  const run = spawnSync(
    'sh',
    [join(HERE, 'uv.sh'), '--frozen', 'python', PYTHON, '--corpus', CORPUS, '--samples', String(IMAGE_SAMPLES)],
    { cwd: PACKAGE, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  );
  if (run.error !== undefined) throw run.error;
  if (run.status !== 0) {
    fail(`image measurement exited ${String(run.status)}\n${run.stdout ?? ''}${run.stderr ?? ''}`);
  }
  const lines = (run.stdout ?? '').trim().split('\n').filter((line) => line.startsWith('{'));
  if (lines.length === 0) fail('image measurement printed no JSON');
  const parsed = JSON.parse(lines[lines.length - 1]);
  return parsed.samples ?? [];
}

function merge(html, images) {
  const out = { schema: SCHEMA, corpus: { slugs: html.slugs.map((entry) => entry.slug), count: html.slugs.length } };
  const htmlMetrics = Object.fromEntries(html.values);
  out.html = {};
  const units = {
    canvasWidth: 'px',
    canvasHeight: 'px',
    titleFontSize: 'px',
    titleWeight: 'weight',
    nodeFontSize: 'px',
    noteFontSize: 'px',
    noteWeight: 'weight',
    mainGap: 'px',
    bandGap: 'px',
    leaderDash: 'px',
    leaderGap: 'px',
    badgeDx: 'px',
    badgeDy: 'px',
    calloutCount: 'count',
    panelDepth: 'count',
    accentTitle: 'count',
    accentEmphasis: 'count',
    accentLabel: 'count',
    accentBorder: 'count',
    boxBorder: 'px',
    boxRadius: 'px',
    boxHeight: 'px',
    plusBorder: 'px',
    plusRadius: 'px',
    plusHeight: 'px',
    mulBorder: 'px',
    mulRadius: 'px',
    mulHeight: 'px',
    badgeBorder: 'px',
    badgeRadius: 'px',
    badgeHeight: 'px',
    panelBorder: 'px',
    panelRadius: 'px',
    panelHeight: 'px',
  };
  for (const [key, values] of Object.entries(htmlMetrics)) {
    const unit = units[key];
    if (unit === undefined) throw new Error(`style:measure: no unit for html.${key}`);
    out.html[key] = pool(values, unit, 'canvas');
  }

  const image = {};
  const canvases = [];
  for (const sample of images) {
    const expected = html.slugs.find((entry) => entry.slug === sample.slug);
    if (expected === undefined) continue;
    const canvasHeight = (sample.height * CANVAS_WIDTH) / sample.width;
    if (Math.abs(canvasHeight - expected.height) / expected.height > 0.01) {
      fail(`${sample.slug}: image aspect gives canvas ${String(Math.round(canvasHeight))}px, the page says ${String(expected.height)}px`);
    }
    if (expected.titleFontSize !== undefined && sample.titleGlyphCanvas !== undefined) {
      const ratio = sample.titleGlyphCanvas / expected.titleFontSize;
      if (ratio >= 0.45 && ratio <= 1.2) canvases.push(sample);
    } else {
      canvases.push(sample);
    }
  }
  image.imageWidth = pool(canvases.map((sample) => sample.width), 'px', 'image');
  image.imageHeight = pool(canvases.map((sample) => sample.height), 'px', 'image');
  image.titleGlyph = pool(canvases.map((sample) => sample.titleGlyphCanvas), 'px', 'canvas');
  image.boxHeight = pool(
    canvases.flatMap((sample) => (sample.boxHeights ?? []).map((value) => Math.round(value / (sample.width / CANVAS_WIDTH)))),
    'px',
    'canvas',
  );
  image.boxPitch = pool(
    canvases.flatMap((sample) => (sample.pitches ?? []).map((value) => Math.round(value / (sample.width / CANVAS_WIDTH)))),
    'px',
    'canvas',
  );
  out.image = image;
  out.corpus.images = canvases.map((sample) => sample.slug);
  out.corpus.dropped = images.length - canvases.length;

  const support = [
    ['html.titleFontSize', out.html.titleFontSize?.n, MIN_SUPPORT.titleFontSize],
    ['html.noteFontSize', out.html.noteFontSize?.n, MIN_SUPPORT.noteFontSize],
    ['html.boxBorder', out.html.boxBorder?.n, MIN_SUPPORT.boxBorder],
    ['html.boxHeight', out.html.boxHeight?.n, MIN_SUPPORT.boxHeight],
    ['html.mainGap', out.html.mainGap?.n, MIN_SUPPORT.mainGap],
    ['html.bandGap', out.html.bandGap?.n, MIN_SUPPORT.bandGap],
    ['html.leaderDash', out.html.leaderDash?.n, MIN_SUPPORT.leaderDash],
    ['html.panelDepth', out.html.panelDepth?.n, MIN_SUPPORT.panelDepth],
    ['image.imageWidth', out.image.imageWidth?.n, MIN_SUPPORT.imageWidth],
    ['image.titleGlyph', out.image.titleGlyph?.n, MIN_SUPPORT.imageTitle],
    ['image.boxHeight', out.image.boxHeight?.n, MIN_SUPPORT.imageBoxHeight],
    ['image.boxPitch', out.image.boxPitch?.n, MIN_SUPPORT.imageBoxPitch],
  ];
  const thin = support.filter(([, count, floor]) => count === undefined || count < floor);
  if (thin.length > 0) {
    fail(
      `measurement support below the floor:\n${thin
        .map(([name, count, floor]) => `  ${name}: ${String(count ?? 0)} < ${String(floor)}`)
        .join('\n')}`,
    );
  }
  return out;
}

function main() {
  if (!existsSync(REPRODUCTION)) {
    fail(`no reproduction directory at ${REPRODUCTION}; pass --corpus <dir> or set LLM_ARCH_CORPUS`);
  }
  const pages = files();
  if (pages.length === 0) fail(`no workbuddy__hy4flash*.html under ${REPRODUCTION}`);
  const html = measureHtml(pages);
  const images = measureImages();
  const merged = merge(html, images);
  writeFileSync(TARGET, `${JSON.stringify(merged, null, 2)}\n`);
  console.log(
    `style:measure: ${String(merged.corpus.count)} pages, ${String(merged.corpus.images.length)} images` +
      (merged.corpus.dropped > 0 ? ` (${String(merged.corpus.dropped)} dropped by the title check)` : ''),
  );
  console.log(`wrote ${TARGET}`);
}

if (import.meta.main) main();
