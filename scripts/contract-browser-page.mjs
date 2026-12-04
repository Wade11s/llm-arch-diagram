/**
 * Browser half of `browser:contract`.
 *
 * The driver prepares `CONFIG` and passes this file to `ego-browser nodejs`.
 */
const fs = await import('node:fs/promises');
const { join } = await import('node:path');
const { pathToFileURL } = await import('node:url');

const OUTPUT = CONFIG.output;
const DPRS = CONFIG.dprs;
const FIXTURES = CONFIG.fixtures;
const FAULT = CONFIG.fault;

/** Tolerances: placed coordinates are integers; marker tips and paint bounds are floats. */
const T = {
  rect: 0.5,
  attribute: 0.01,
  textWidth: 1,
  fit: 0.55,
  endpoint: 0.55,
  pathLength: 0.01,
  vertex: 0.01,
  markerTip: 0.25,
  paint: 0.02,
  crossDpr: 0.01,
};

const near = (actual, expected, tolerance) =>
  typeof actual === 'number' &&
  Number.isFinite(actual) &&
  typeof expected === 'number' &&
  Number.isFinite(expected) &&
  Math.abs(actual - expected) <= tolerance;

const round = (value) => Math.round(value * 1000) / 1000;

function plain(runs) {
  return (runs ?? [])
    .map((run) => (typeof run === 'string' ? run : 'br' in run ? '' : run.em))
    .join('');
}

function normalized(value) {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function expectedText(part) {
  switch (part.paint) {
    case 'box':
    case 'text':
      return plain(part.runs);
    case 'badge':
      return part.text;
    case 'note':
      return `${plain(part.runs)}${part.bullets.map(plain).join('')}`;
    case 'operator':
      return part.operator === 'add' ? '+' : '×';
    default:
      return undefined;
  }
}

function expectedLines(part) {
  switch (part.paint) {
    case 'box':
    case 'text':
    case 'badge':
    case 'operator':
      return part.measurement?.lines ?? [];
    case 'note':
      return [
        ...(part.measurement?.text?.lines ?? []),
        ...(part.measurement?.bullets ?? []).flatMap((bullet) => bullet.lines),
      ];
    default:
      return undefined;
  }
}

function expectedLineCount(part) {
  switch (part.paint) {
    case 'box':
    case 'text':
    case 'badge':
      return part.measurement?.count;
    case 'note': {
      if (part.measurement === undefined) return undefined;
      const bullets = part.measurement.bullets ?? [];
      return (part.measurement.text?.count ?? 0) + bullets.reduce((total, bullet) => total + bullet.count, 0);
    }
    case 'operator':
      return part.measurement?.count ?? 1;
    default:
      return undefined;
  }
}

function parseColor(value) {
  if (typeof value !== 'string') return undefined;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (hex !== null) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((digit) => digit + digit).join('') : hex[1];
    return [0, 2, 4].map((offset) => parseInt(digits.slice(offset, offset + 2), 16));
  }
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(value.trim());
  return rgb === null ? undefined : [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
}

function sameColor(actual, expected) {
  const first = parseColor(actual);
  const second = parseColor(expected);
  if (first === undefined || second === undefined) return false;
  return first.every((channel, index) => Math.abs(channel - second[index]) <= 1);
}

function bandsOf(node) {
  const bands = [];
  for (const range of node.text ?? []) {
    for (const line of range.lines) {
      if (!(line.width > 0) && !(line.height > 0)) continue;
      const find = bands.find((band) => Math.abs(band.top - line.y) <= 0.5);
      if (find === undefined) {
        bands.push({
          top: line.y,
          left: line.x,
          right: line.x + line.width,
          bottom: line.y + line.height,
        });
        continue;
      }
      find.left = Math.min(find.left, line.x);
      find.right = Math.max(find.right, line.x + line.width);
      find.top = Math.min(find.top, line.y);
      find.bottom = Math.max(find.bottom, line.y + line.height);
    }
  }
  return bands.sort((first, second) => first.top - second.top);
}

function pathPoints(d) {
  const tokens = String(d ?? '').match(/[MLmlCcQqZz]|-?\d*\.?\d+(?:e[-+]?\d+)?/g);
  if (tokens === null) return undefined;
  const points = [];
  let command;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (/^[A-Za-z]$/.test(token)) {
      command = token;
      if (command === 'Z' || command === 'z') continue;
      if (command !== 'M' && command !== 'L' && command !== 'm' && command !== 'l') return undefined;
      continue;
    }
    if (command !== 'M' && command !== 'L' && command !== 'm' && command !== 'l') return undefined;
    const x = Number(token);
    const y = Number(tokens[++index]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
    points.push({ x, y, command });
  }
  return points.length >= 2 ? points : undefined;
}

function polylineLength(points) {
  let total = 0;
  for (let index = 1; index < points.length; index++) {
    total += Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
  }
  return total;
}

function geometryOf(measured) {
  return {
    canvas: measured.canvas,
    svg: measured.svg,
    marker: measured.marker,
    nodes: measured.nodes.map((node) => ({
      key: node.key,
      rect: node.rect,
      bbox: node.bbox,
      attrs: node.attrs,
      style: node.style,
      overflow: node.overflow,
      runs: node.runs,
      text: (node.text ?? []).map((range) => ({ value: range.value, rect: range.rect, lines: range.lines })),
      dots: node.dots,
      brace: node.brace,
    })),
    wires: measured.wires.map((wire) => ({
      d: wire.d,
      length: wire.length,
      start: wire.start,
      end: wire.end,
      before: wire.before,
      bbox: wire.bbox,
      stroke: wire.stroke,
      strokeWidth: wire.strokeWidth,
      strokeDasharray: wire.strokeDasharray,
      markerEnd: wire.markerEnd,
    })),
  };
}

function diff(path, actual, expected, emit, tolerance) {
  if (expected === null || typeof expected !== 'object') {
    if (typeof expected === 'number') {
      if (!near(actual, expected, tolerance)) {
        emit(path, `expected ${expected} within ${tolerance}, measured ${format(actual)}`, {
          expected,
          actual,
        });
      }
      return;
    }
    if (actual !== expected) {
      emit(path, `expected ${JSON.stringify(expected)}, measured ${JSON.stringify(actual)}`, {
        expected,
        actual,
      });
    }
    return;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) {
      emit(path, `expected an array of ${expected.length}, measured ${format(actual)}`, { expected: `array[${expected.length}]`, actual });
      return;
    }
    if (actual.length !== expected.length) {
      emit(path, `expected ${expected.length} entries, measured ${actual.length}`, { expected: expected.length, actual: actual.length });
    }
    expected.forEach((entry, index) => diff(`${path}[${index}]`, actual[index], entry, emit, tolerance));
    return;
  }
  if (actual === null || typeof actual !== 'object') {
    emit(path, `expected an object, measured ${format(actual)}`, { expected: 'object', actual });
    return;
  }
  for (const key of Object.keys(expected)) diff(`${path}.${key}`, actual[key], expected[key], emit, tolerance);
}

function format(value) {
  if (value === undefined) return 'undefined';
  if (typeof value === 'number') return String(round(value));
  return JSON.stringify(value);
}

function measure() {
  const canvas = document.querySelector('main.atlas');
  if (!(canvas instanceof HTMLElement)) return { error: 'main.atlas is missing' };
  const svg = canvas.querySelector('svg.atlas-wires');
  if (!(svg instanceof SVGSVGElement)) return { error: 'svg.atlas-wires is missing' };
  const ctm = svg.getScreenCTM();
  if (ctm === null) return { error: 'svg.atlas-wires has no screen CTM' };
  const marker = svg.querySelector('marker#atlas-arrow-ink');
  if (!(marker instanceof SVGMarkerElement)) return { error: 'marker#atlas-arrow-ink is missing' };
  const markerPath = marker.querySelector('path');
  if (!(markerPath instanceof SVGPathElement)) return { error: 'marker#atlas-arrow-ink has no path' };

  const canvasRect = canvas.getBoundingClientRect();
  const rel = (box) => ({
    x: box.x - canvasRect.x,
    y: box.y - canvasRect.y,
    width: box.width,
    height: box.height,
  });
  const style = (element) => {
    const computed = getComputedStyle(element);
    return {
      display: computed.display,
      textAlign: computed.textAlign,
      whiteSpace: computed.whiteSpace,
      fontSize: computed.fontSize,
      fontWeight: computed.fontWeight,
      lineHeight: computed.lineHeight,
      color: computed.color,
      background: computed.backgroundColor,
      fill: computed.fill,
      stroke: computed.stroke,
      strokeWidth: computed.strokeWidth,
      strokeDasharray: computed.strokeDasharray,
      borderTopWidth: computed.borderTopWidth,
      borderRightWidth: computed.borderRightWidth,
      borderBottomWidth: computed.borderBottomWidth,
      borderLeftWidth: computed.borderLeftWidth,
      borderStyle: computed.borderStyle,
      borderTopLeftRadius: computed.borderTopLeftRadius,
      borderTopRightRadius: computed.borderTopRightRadius,
      borderBottomRightRadius: computed.borderBottomRightRadius,
      borderBottomLeftRadius: computed.borderBottomLeftRadius,
      paddingInlineStart: computed.paddingInlineStart,
      paddingInlineEnd: computed.paddingInlineEnd,
      transform: computed.transform,
    };
  };
  const box = (element) => {
    const computed = getComputedStyle(element);
    return {
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
      paddingBox: {
        width: element.clientWidth,
        height: element.clientHeight,
        borderLeft: parseFloat(computed.borderLeftWidth),
        borderTop: parseFloat(computed.borderTopWidth),
      },
    };
  };

  const nodes = [...canvas.querySelectorAll('[data-key]')].map((element) => {
    const isSvg = element instanceof SVGElement;
    const node = {
      key: element.getAttribute('data-key'),
      id: element.getAttribute('data-id'),
      kind: element.getAttribute('data-kind'),
      tag: element.tagName.toLowerCase(),
      svg: isSvg,
      className: element.getAttribute('class') ?? '',
      rect: rel(element.getBoundingClientRect()),
      style: style(element),
    };
    if (isSvg) {
      const bbox = element.getBBox();
      node.bbox = { x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height };
      node.attrs = {
        x: element.getAttribute('x'),
        y: element.getAttribute('y'),
        width: element.getAttribute('width'),
        height: element.getAttribute('height'),
        rx: element.getAttribute('rx'),
      };
      return node;
    }
    node.overflow = box(element);
    node.textContent = element.textContent ?? '';
    const runs = element.querySelector('.atlas-runs');
    if (runs instanceof HTMLElement) node.runs = box(runs);
    const text = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let textNode;
    while ((textNode = walker.nextNode())) {
      const value = textNode.textContent ?? '';
      if (value.trim().length === 0) continue;
      const range = document.createRange();
      range.selectNodeContents(textNode);
      text.push({
        value,
        parent: textNode.parentElement?.getAttribute('class') ?? '',
        rect: rel(range.getBoundingClientRect()),
        lines: [...range.getClientRects()].map(rel),
      });
    }
    node.text = text;
    node.dots = [...element.querySelectorAll(':scope > i')].map((dot) => rel(dot.getBoundingClientRect()));
    const brace = element.querySelector('svg');
    if (brace instanceof SVGSVGElement) {
      const path = brace.querySelector('path');
      const bounds = path instanceof SVGPathElement ? path.getBBox() : undefined;
      node.brace = {
        width: brace.width.baseVal.value,
        height: brace.height.baseVal.value,
        viewBox: brace.getAttribute('viewBox'),
        path: path?.getAttribute('d') ?? null,
        bbox: bounds === undefined ? undefined : { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
        length: path instanceof SVGPathElement ? path.getTotalLength() : undefined,
      };
    }
    return node;
  });

  const wires = [...svg.querySelectorAll('path.atlas-wire')].map((path, index) => {
    const length = path.getTotalLength();
    const sample = Math.min(0.5, length / 1000);
    const at = (distance) => path.getPointAtLength(distance);
    const start = at(0);
    const end = at(length);
    const before = at(Math.max(0, length - sample));
    const bbox = path.getBBox();
    const computed = getComputedStyle(path);
    return {
      index,
      from: path.getAttribute('data-from'),
      to: path.getAttribute('data-to'),
      className: path.getAttribute('class'),
      d: path.getAttribute('d'),
      markerEnd: path.getAttribute('marker-end'),
      markerEndStyle: computed.markerEnd,
      stroke: computed.stroke,
      strokeWidth: computed.strokeWidth,
      strokeDasharray: computed.strokeDasharray,
      length,
      start: { x: start.x, y: start.y },
      end: { x: end.x, y: end.y },
      before: { x: before.x, y: before.y },
      bbox: { x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height },
    };
  });

  const markerBBox = markerPath.getBBox();
  const header = {
    dpr: devicePixelRatio,
    viewport: { width: innerWidth, height: innerHeight },
    document: {
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
    },
    canvas: {
      rect: { x: canvasRect.x, y: canvasRect.y, width: canvasRect.width, height: canvasRect.height },
      native: {
        offsetWidth: canvas.offsetWidth,
        offsetHeight: canvas.offsetHeight,
        clientWidth: canvas.clientWidth,
        clientHeight: canvas.clientHeight,
        scrollWidth: canvas.scrollWidth,
        scrollHeight: canvas.scrollHeight,
      },
    },
    svg: {
      rect: rel(svg.getBoundingClientRect()),
      width: svg.width.baseVal.value,
      height: svg.height.baseVal.value,
      viewBox: svg.getAttribute('viewBox'),
      ctm: { a: ctm.a, b: ctm.b, c: ctm.c, d: ctm.d, e: ctm.e, f: ctm.f },
    },
    marker: {
      viewBox: marker.getAttribute('viewBox'),
      refX: marker.getAttribute('refX'),
      refY: marker.getAttribute('refY'),
      markerWidth: marker.getAttribute('markerWidth'),
      markerHeight: marker.getAttribute('markerHeight'),
      markerUnits: marker.getAttribute('markerUnits'),
      orient: marker.getAttribute('orient'),
      path: markerPath.getAttribute('d'),
      bbox: { x: markerBBox.x, y: markerBBox.y, width: markerBBox.width, height: markerBBox.height },
      fill: getComputedStyle(markerPath).fill,
    },
    nodes,
    wires,
  };
  return header;
}

function screenPoint(ctm, point) {
  return { x: ctm.a * point.x + ctm.c * point.y + ctm.e, y: ctm.b * point.x + ctm.d * point.y + ctm.f };
}

function userPoint(measured, point) {
  const screen = screenPoint(measured.svg.ctm, point);
  return { x: screen.x - measured.canvas.rect.x, y: screen.y - measured.canvas.rect.y };
}

function wireIndex(scope, index) {
  return `${scope}/wires[${index}]`;
}

function nodeIndex(scope, key) {
  return `${scope}/nodes[${key}]`;
}

function checkCanvas(emit, scope, measured, fixture) {
  const placed = fixture.placed;
  if (measured.error !== undefined) {
    emit(`${scope}/canvas`, `missing measurement: ${measured.error}`, { expected: 'canvas measurement', actual: measured.error });
    return false;
  }
  for (const [axis, expected] of [['x', 0], ['y', 0], ['width', placed.width], ['height', placed.height]]) {
    if (!near(measured.canvas.rect[axis], expected, T.rect)) {
      emit(`${scope}/canvas/rect.${axis}`, `DOM rect ${axis} should be ${expected}, measured ${format(measured.canvas.rect[axis])}`, {
        expected,
        actual: measured.canvas.rect[axis],
      });
    }
  }
  for (const [axis, expected] of [['offsetWidth', placed.width], ['offsetHeight', placed.height], ['clientWidth', placed.width], ['clientHeight', placed.height]]) {
    if (!near(measured.canvas.native[axis], expected, T.rect)) {
      emit(`${scope}/canvas/native.${axis}`, `native canvas ${axis} should be ${expected}, measured ${format(measured.canvas.native[axis])}`, {
        expected,
        actual: measured.canvas.native[axis],
      });
    }
  }
  for (const [field, expected] of [
    ['width', placed.width],
    ['height', placed.height],
    ['viewBox', `0 0 ${placed.width} ${placed.height}`],
  ]) {
    if (field === 'viewBox') {
      if (measured.svg.viewBox !== expected) {
        emit(`${scope}/svg.viewBox`, `viewBox should be "${expected}", measured ${format(measured.svg.viewBox)}`, {
          expected,
          actual: measured.svg.viewBox,
        });
      }
    } else if (!near(measured.svg[field], expected, T.attribute)) {
      emit(`${scope}/svg.${field}`, `svg ${field} should be ${expected}, measured ${format(measured.svg[field])}`, {
        expected,
        actual: measured.svg[field],
      });
    }
  }
  for (const [field, expected] of [['x', 0], ['y', 0], ['width', placed.width], ['height', placed.height]]) {
    if (!near(measured.svg.rect[field], expected, T.rect)) {
      emit(`${scope}/svg.rect.${field}`, `svg rect ${field} should be ${expected}, measured ${format(measured.svg.rect[field])}`, {
        expected,
        actual: measured.svg.rect[field],
      });
    }
  }
  const ctm = measured.svg.ctm;
  for (const [field, expected] of [['a', 1], ['b', 0], ['c', 0], ['d', 1]]) {
    if (!near(ctm[field], expected, T.attribute)) {
      emit(`${scope}/svg.ctm.${field}`, `CTM ${field} should be ${expected}, measured ${format(ctm[field])}`, {
        expected,
        actual: ctm[field],
      });
    }
  }
  for (const [field, expected] of [['e', measured.canvas.rect.x], ['f', measured.canvas.rect.y]]) {
    if (!near(ctm[field], expected, T.rect)) {
      emit(`${scope}/svg.ctm.${field}`, `svg user origin ${field} should sit at the canvas origin ${expected}, measured ${format(ctm[field])}`, {
        expected,
        actual: ctm[field],
      });
    }
  }
  if (!(measured.viewport.width >= placed.width) || !(measured.viewport.height >= placed.height)) {
    emit(`${scope}/viewport`, `viewport ${measured.viewport.width}x${measured.viewport.height} clips the ${placed.width}x${placed.height} canvas`, {
      expected: `${placed.width}x${placed.height}`,
      actual: `${measured.viewport.width}x${measured.viewport.height}`,
    });
  }
  if (measured.document.scrollWidth > placed.width + T.rect || measured.document.scrollHeight > placed.height + T.rect) {
    emit(`${scope}/document.scroll`, `document scrolls past the canvas: ${measured.document.scrollWidth}x${measured.document.scrollHeight}`, {
      expected: { width: placed.width, height: placed.height },
      actual: measured.document,
    });
  }
  return true;
}

function checkMarker(emit, scope, measured, fixture) {
  const marker = measured.marker;
  const viewBox = String(marker.viewBox ?? '').trim().split(/[\s,]+/).map(Number);
  if (viewBox.length !== 4 || viewBox.some((value) => !Number.isFinite(value))) {
    emit(`${scope}/marker.viewBox`, `expected four viewBox numbers, measured ${format(marker.viewBox)}`, { expected: 'x y width height', actual: marker.viewBox });
    return;
  }
  const [viewX, viewY, viewWidth, viewHeight] = viewBox;
  if (!(viewWidth > 0) || !(viewHeight > 0)) {
    emit(`${scope}/marker.viewBox`, `viewBox size must be positive, measured ${format(marker.viewBox)}`, { expected: 'positive', actual: marker.viewBox });
    return;
  }
  const refX = Number(marker.refX);
  const refY = Number(marker.refY);
  const markerWidth = Number(marker.markerWidth);
  const markerHeight = Number(marker.markerHeight);
  if (!Number.isFinite(refX) || !Number.isFinite(refY)) {
    emit(`${scope}/marker.ref`, `refX/refY must be numbers, measured ${format(marker.refX)}/${format(marker.refY)}`, { expected: 'numbers', actual: [marker.refX, marker.refY] });
  } else {
    if (refX < viewX - T.attribute || refX > viewX + viewWidth + T.attribute) {
      emit(`${scope}/marker.refX`, `refX ${refX} leaves the viewBox [${viewX}, ${viewX + viewWidth}]`, { expected: `[${viewX}, ${viewX + viewWidth}]`, actual: refX });
    }
    if (refY < viewY - T.attribute || refY > viewY + viewHeight + T.attribute) {
      emit(`${scope}/marker.refY`, `refY ${refY} leaves the viewBox [${viewY}, ${viewY + viewHeight}]`, { expected: `[${viewY}, ${viewY + viewHeight}]`, actual: refY });
    }
  }
  for (const [field, value] of [['markerWidth', markerWidth], ['markerHeight', markerHeight]]) {
    if (!(value > 0)) {
      emit(`${scope}/marker.${field}`, `${field} must be positive, measured ${format(marker[field])}`, { expected: 'positive', actual: marker[field] });
    }
  }
  if (marker.markerUnits !== 'userSpaceOnUse' && marker.markerUnits !== 'strokeWidth') {
    emit(`${scope}/marker.markerUnits`, `markerUnits should be userSpaceOnUse or strokeWidth, measured ${format(marker.markerUnits)}`, { expected: 'userSpaceOnUse|strokeWidth', actual: marker.markerUnits });
  }
  if (marker.orient !== 'auto') {
    emit(`${scope}/marker.orient`, `orient should be auto, measured ${format(marker.orient)}`, { expected: 'auto', actual: marker.orient });
  }
  if (!sameColor(marker.fill, fixture.paint.ink)) {
    emit(`${scope}/marker.fill`, `marker fill should be the ink ${fixture.paint.ink}, measured ${format(marker.fill)}`, { expected: fixture.paint.ink, actual: marker.fill });
  }
  const points = pathPoints(marker.path);
  if (points === undefined || points.length !== 3) {
    emit(`${scope}/marker.path`, `expected a three-vertex marker path, measured ${format(marker.path)}`, { expected: '3 vertices', actual: marker.path });
    return;
  }
  const bbox = marker.bbox;
  if (!(bbox.width > 0) || !(bbox.height > 0)) {
    emit(`${scope}/marker.pathBBox`, `marker path bbox must be positive, measured ${format(JSON.stringify(bbox))}`, { expected: 'positive width and height', actual: bbox });
    return;
  }
  const inside =
    bbox.x >= viewX - T.attribute &&
    bbox.y >= viewY - T.attribute &&
    bbox.x + bbox.width <= viewX + viewWidth + T.attribute &&
    bbox.y + bbox.height <= viewY + viewHeight + T.attribute;
  if (!inside) {
    emit(`${scope}/marker.pathBBox`, `marker path bbox ${JSON.stringify(bbox)} leaves viewBox ${JSON.stringify(viewBox)}`, { expected: viewBox, actual: bbox });
  }
  const tipX = Math.max(...points.map((point) => point.x));
  const tipVertices = points.filter((point) => Math.abs(point.x - tipX) <= T.attribute);
  const vertexTip = {
    x: (tipX - refX) * (markerWidth / viewWidth),
    y: ((tipVertices.reduce((total, point) => total + point.y, 0) / tipVertices.length) - refY) * (markerHeight / viewHeight),
  };
  const bboxTip = {
    x: ((bbox.x + bbox.width) - refX) * (markerWidth / viewWidth),
    y: ((bbox.y + bbox.height / 2) - refY) * (markerHeight / viewHeight),
  };
  if (!near(vertexTip.x, bboxTip.x, T.attribute) || !near(vertexTip.y, bboxTip.y, T.attribute)) {
    emit(`${scope}/marker.tip`, `marker path tip ${JSON.stringify(vertexTip)} disagrees with its bbox tip ${JSON.stringify(bboxTip)}`, { expected: bboxTip, actual: vertexTip });
  }
}

function markerTipOf(measured, wire) {
  const marker = measured.marker;
  const viewBox = String(marker.viewBox ?? '').trim().split(/[\s,]+/).map(Number);
  const [, , viewWidth, viewHeight] = viewBox;
  const refX = Number(marker.refX);
  const refY = Number(marker.refY);
  const markerWidth = Number(marker.markerWidth);
  const markerHeight = Number(marker.markerHeight);
  const strokeWidth = Number.parseFloat(wire.strokeWidth);
  const unit = marker.markerUnits === 'strokeWidth' ? strokeWidth : 1;
  const scale = Math.min(markerWidth / viewWidth, markerHeight / viewHeight) * unit;
  const tip = { x: (marker.bbox.x + marker.bbox.width - refX) * scale, y: (marker.bbox.y + marker.bbox.height / 2 - refY) * scale };
  const start = userPoint(measured, wire.before);
  const end = userPoint(measured, wire.end);
  const delta = { x: end.x - start.x, y: end.y - start.y };
  const length = Math.hypot(delta.x, delta.y);
  if (!(length > 0)) return undefined;
  const tangent = { x: delta.x / length, y: delta.y / length };
  const normal = { x: -tangent.y, y: tangent.x };
  return {
    x: end.x + tangent.x * tip.x + normal.x * tip.y,
    y: end.y + tangent.y * tip.x + normal.y * tip.y,
  };
}

function wirePaint(measured, wire) {
  const stroke = Number.parseFloat(wire.strokeWidth);
  const half = stroke / 2;
  const bbox = wire.bbox;
  const strokeBounds = {
    x: bbox.x - half,
    y: bbox.y - half,
    right: bbox.x + bbox.width + half,
    bottom: bbox.y + bbox.height + half,
  };
  let left = strokeBounds.x;
  let top = strokeBounds.y;
  let right = strokeBounds.right;
  let bottom = strokeBounds.bottom;
  if (wire.markerEnd !== null) {
    const marker = measured.marker;
    const viewBox = String(marker.viewBox ?? '').trim().split(/[\s,]+/).map(Number);
    const [, , viewWidth, viewHeight] = viewBox;
    const refX = Number(marker.refX);
    const refY = Number(marker.refY);
    const markerWidth = Number(marker.markerWidth);
    const markerHeight = Number(marker.markerHeight);
    const unit = marker.markerUnits === 'strokeWidth' ? Number.parseFloat(wire.strokeWidth) : 1;
    const scale = Math.min(markerWidth / viewWidth, markerHeight / viewHeight) * unit;
    const start = userPoint(measured, wire.before);
    const end = userPoint(measured, wire.end);
    const delta = { x: end.x - start.x, y: end.y - start.y };
    const length = Math.hypot(delta.x, delta.y);
    const outline = pathPoints(marker.path);
    if (length > 0 && outline !== undefined) {
      const tangent = { x: delta.x / length, y: delta.y / length };
      const normal = { x: -tangent.y, y: tangent.x };
      for (const vertex of outline) {
        const local = { x: (vertex.x - refX) * scale, y: (vertex.y - refY) * scale };
        const point = {
          x: end.x + tangent.x * local.x + normal.x * local.y,
          y: end.y + tangent.y * local.x + normal.y * local.y,
        };
        left = Math.min(left, point.x);
        top = Math.min(top, point.y);
        right = Math.max(right, point.x);
        bottom = Math.max(bottom, point.y);
      }
    }
  }
  const origin = userPoint(measured, { x: 0, y: 0 });
  return { x: left + origin.x, y: top + origin.y, width: right - left, height: bottom - top };
}

function checkNodes(emit, scope, measured, fixture) {
  const placed = fixture.placed;
  const expected = new Map(
    placed.nodes.filter((node) => node.part.paint !== 'none').map((node) => [node.key, node]),
  );
  const seen = new Set();
  for (const node of measured.nodes) {
    if (node.key === null) {
      emit(`${scope}/nodes.unkeyed`, 'measured node has no data-key', { expected: 'data-key', actual: node.tag });
      continue;
    }
    if (seen.has(node.key)) {
      emit(nodeIndex(scope, node.key), 'duplicate data-key in the document', { expected: 'one element', actual: 2 });
      continue;
    }
    seen.add(node.key);
    const placedNode = expected.get(node.key);
    if (placedNode === undefined) {
      emit(nodeIndex(scope, node.key), `rendered node has no placed geometry (${node.tag})`, { expected: 'placed node', actual: node.key });
      continue;
    }
    const path = nodeIndex(scope, node.key);
    for (const [field, value] of Object.entries(placedNode.rect)) {
      if (!near(node.rect[field], value, T.rect)) {
        emit(`${path}.rect.${field}`, `rect ${field} should be ${value}, measured ${format(node.rect[field])}`, { expected: value, actual: node.rect[field] });
      }
    }
    if (node.id !== placedNode.id) {
      emit(`${path}.id`, `data-id should be ${placedNode.id}, measured ${format(node.id)}`, { expected: placedNode.id, actual: node.id });
    }
    if (node.kind !== placedNode.kind) {
      emit(`${path}.kind`, `data-kind should be ${placedNode.kind}, measured ${format(node.kind)}`, { expected: placedNode.kind, actual: node.kind });
    }
    const part = placedNode.part;
    if (
      node.rect.x < -T.rect ||
      node.rect.y < -T.rect ||
      node.rect.x + node.rect.width > fixture.placed.width + T.rect ||
      node.rect.y + node.rect.height > fixture.placed.height + T.rect
    ) {
      emit(`${path}.paint`, `node box leaves the ${fixture.placed.width}x${fixture.placed.height} canvas`, { expected: { width: fixture.placed.width, height: fixture.placed.height }, actual: node.rect });
    }
    const placedPaint = placedNode.paintRect ?? placedNode.rect;
    if (
      placedPaint.x < 0 ||
      placedPaint.y < 0 ||
      placedPaint.x + placedPaint.width > fixture.placed.width ||
      placedPaint.y + placedPaint.height > fixture.placed.height
    ) {
      emit(`${path}.paint.placed`, `placed paint box leaves the ${fixture.placed.width}x${fixture.placed.height} canvas`, { expected: { width: fixture.placed.width, height: fixture.placed.height }, actual: placedPaint });
    }
    const isSvg = part.paint === 'panel' && part.dashed === true;
    if (node.svg !== isSvg) {
      emit(`${path}.tag`, `expected a ${isSvg ? 'svg rect' : 'html element'}, measured <${node.tag}>`, { expected: isSvg ? 'svg' : 'html', actual: node.tag });
    }
    if (isSvg) {
      for (const [field, value] of Object.entries({ x: placedNode.rect.x, y: placedNode.rect.y, width: placedNode.rect.width, height: placedNode.rect.height })) {
        if (!near(Number(node.attrs[field]), value, T.attribute)) {
          emit(`${path}.attrs.${field}`, `svg ${field} should be ${value}, measured ${format(node.attrs[field])}`, { expected: value, actual: node.attrs[field] });
        }
      }
      if (!near(Number(node.attrs.rx), part.radius, T.attribute)) {
        emit(`${path}.attrs.rx`, `svg rx should be ${part.radius}, measured ${format(node.attrs.rx)}`, { expected: part.radius, actual: node.attrs.rx });
      }
    }
    checkPaint(emit, path, part, node.style, fixture);
    checkText(emit, path, node, part, placedNode, fixture);
  }
  for (const key of expected.keys()) {
    if (seen.has(key)) continue;
    emit(nodeIndex(scope, key), 'placed node has no rendered element', { expected: key, actual: 'missing' });
  }
  for (const node of placed.nodes.filter((entry) => entry.part.paint === 'none')) {
    if (seen.has(node.key)) {
      emit(nodeIndex(scope, node.key), 'paint:none node must not render an element', { expected: 'no element', actual: node.key });
    }
  }
}

function checkPaint(emit, path, part, style, fixture) {
  const border = (expected) => {
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      const value = Number.parseFloat(style[`border${side}Width`]);
      if (!near(value, expected, T.attribute)) {
        emit(`${path}.style.border${side}Width`, `border ${side.toLowerCase()} width should be ${expected}, measured ${format(style[`border${side}Width`])}`, { expected, actual: style[`border${side}Width`] });
      }
    }
  };
  const radius = (value) => {
    for (const corner of ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft']) {
      const measured = Number.parseFloat(style[`border${corner}Radius`]);
      if (!near(measured, value, T.attribute)) {
        emit(`${path}.style.border${corner}Radius`, `radius should be ${value}, measured ${format(style[`border${corner}Radius`])}`, { expected: value, actual: style[`border${corner}Radius`] });
      }
    }
  };
  const font = (measurement, label = 'text') => {
    if (measurement === undefined) {
      emit(`${path}.${label}`, 'missing text measurement on the placed part', { expected: 'measurement', actual: undefined });
      return;
    }
    if (!near(Number.parseFloat(style.fontSize), measurement.fontSize, T.attribute)) {
      emit(`${path}.style.fontSize`, `font-size should be ${measurement.fontSize}px, measured ${format(style.fontSize)}`, { expected: `${measurement.fontSize}px`, actual: style.fontSize });
    }
    if (String(measurement.weight) !== String(style.fontWeight)) {
      emit(`${path}.style.fontWeight`, `font-weight should be ${measurement.weight}, measured ${format(style.fontWeight)}`, { expected: measurement.weight, actual: style.fontWeight });
    }
  };
  switch (part.paint) {
    case 'box':
      border(fixture.stroke);
      radius(part.radius);
      font(part.measurement);
      if (!near(Number.parseFloat(style.lineHeight), part.measurement?.lineHeight ?? part.lineHeight, T.attribute)) {
        emit(`${path}.style.lineHeight`, `line-height should be ${part.measurement?.lineHeight ?? part.lineHeight}px, measured ${format(style.lineHeight)}`, { expected: `${part.measurement?.lineHeight ?? part.lineHeight}px`, actual: style.lineHeight });
      }
      if (!near(Number.parseFloat(style.paddingInlineStart), part.inset, T.attribute) || !near(Number.parseFloat(style.paddingInlineEnd), part.inset, T.attribute)) {
        emit(`${path}.style.paddingInline`, `padding-inline should be ${part.inset}px, measured ${format(style.paddingInlineStart)}/${format(style.paddingInlineEnd)}`, { expected: part.inset, actual: [style.paddingInlineStart, style.paddingInlineEnd] });
      }
      break;
    case 'panel':
      if (part.dashed !== true) {
        border(part.width);
        radius(part.radius);
      }
      break;
    case 'operator':
      border(fixture.stroke);
      font(part.measurement);
      break;
    case 'badge':
      radius(part.radius);
      font(part.measurement);
      break;
    case 'text':
      font(part.measurement);
      if (part.lineHeight !== undefined && !near(Number.parseFloat(style.lineHeight), part.measurement?.lineHeight ?? part.lineHeight, T.attribute)) {
        emit(`${path}.style.lineHeight`, `line-height should be ${part.measurement?.lineHeight ?? part.lineHeight}px, measured ${format(style.lineHeight)}`, { expected: `${part.measurement?.lineHeight ?? part.lineHeight}px`, actual: style.lineHeight });
      }
      checkAlign(emit, path, part.align, style);
      break;
    case 'note':
      font(part.measurement?.text ?? part.measurement?.bullets?.[0]);
      break;
    default:
      break;
  }
}

function checkAlign(emit, path, align, style) {
  const expected = align === 'center' ? 'center' : align === 'end' ? 'right' : 'start';
  if (style.textAlign !== expected) {
    emit(`${path}.style.textAlign`, `text-align should be ${expected}, measured ${format(style.textAlign)}`, { expected, actual: style.textAlign });
  }
}

function checkText(emit, path, node, part, placedNode, fixture) {
  const text = expectedText(part);
  if (text !== undefined) {
    const measured = normalized(node.textContent);
    if (measured !== normalized(text)) {
      emit(`${path}.textContent`, `rendered text should be ${JSON.stringify(normalized(text))}, measured ${JSON.stringify(measured)}`, { expected: normalized(text), actual: measured });
    }
  }
  if (part.paint === 'ellipsis') {
    checkDots(emit, path, node, part);
    return;
  }
  const lines = expectedLines(part);
  if (lines === undefined) return;
  const bands = bandsOf(node);
  const count = expectedLineCount(part);
  if (count !== undefined && bands.length !== count) {
    emit(`${path}.text.lines`, `expected ${count} rendered text line(s), measured ${bands.length}`, { expected: count, actual: bands.length });
  }
  if (bands.length !== lines.length) {
    emit(`${path}.text.lineWidths`, `expected ${lines.length} measured line width(s), rendered ${bands.length}`, { expected: lines.length, actual: bands.length });
  } else {
    bands.forEach((band, index) => {
      const width = band.right - band.left;
      if (width > lines[index] + T.textWidth) {
        emit(`${path}.text.lineWidths[${index}]`, `line ${index} renders ${format(width)} wide, wider than the ${lines[index]} the layout reserved`, { expected: lines[index], actual: round(width) });
      }
    });
  }
  const paint = placedNode.rect;
  const paintBox = placedNode.paintRect ?? placedNode.rect;
  bands.forEach((band, index) => {
    if (band.left < paint.x - T.fit || band.right > paint.x + paint.width + T.fit) {
      emit(`${path}.text.lines[${index}]`, `line ${index} leaves the node box horizontally [${paint.x}, ${paint.x + paint.width}]`, { expected: paint, actual: { left: band.left, right: band.right } });
    }
    const center = (band.top + band.bottom) / 2;
    if (center < paint.y - T.fit || center > paint.y + paint.height + T.fit) {
      emit(`${path}.text.lines[${index}].vertical`, `line ${index} center ${format(center)} leaves the node box [${paint.y}, ${paint.y + paint.height}]`, { expected: paint, actual: { center } });
    }
    if (part.paint === 'text' || part.paint === 'note') {
      if (Math.abs(band.left - paintBox.x) > 1) {
        emit(`${path}.text.lines[${index}].align.start`, `line ${index} starts at ${format(band.left)}, placed paint starts at ${paintBox.x}`, { expected: paintBox.x, actual: band.left });
      }
      if (part.paint === 'text' && Math.abs(band.right - (paintBox.x + paintBox.width)) > 1) {
        emit(`${path}.text.lines[${index}].align.end`, `line ${index} ends at ${format(band.right)}, placed paint ends at ${paintBox.x + paintBox.width}`, { expected: paintBox.x + paintBox.width, actual: band.right });
      }
    }
    if (part.paint === 'box' || part.paint === 'badge') {
      const bandCenter = (band.left + band.right) / 2;
      const target = node.rect.x + node.rect.width / 2;
      if (Math.abs(bandCenter - target) > T.fit) {
        emit(`${path}.text.lines[${index}].align.center`, `line ${index} centers at ${format(bandCenter)}, node centers at ${format(target)}`, { expected: target, actual: bandCenter });
      }
    }
  });
  if (node.overflow !== undefined) {
    const limit = T.fit * 2;
    if (node.overflow.scrollWidth > node.overflow.clientWidth + limit) {
      emit(`${path}.overflow.horizontal`, `content overflows the node: scrollWidth ${node.overflow.scrollWidth} > clientWidth ${node.overflow.clientWidth}`, { expected: node.overflow.clientWidth, actual: node.overflow.scrollWidth });
    }
    if (node.overflow.scrollHeight > node.overflow.clientHeight + limit) {
      emit(`${path}.overflow.vertical`, `content overflows the node: scrollHeight ${node.overflow.scrollHeight} > clientHeight ${node.overflow.clientHeight}`, { expected: node.overflow.clientHeight, actual: node.overflow.scrollHeight });
    }
  }
  if (node.runs !== undefined) {
    const limit = T.fit * 2;
    if (node.runs.scrollWidth > node.runs.clientWidth + limit) {
      emit(`${path}.overflow.runs`, `inline content overflows its box: scrollWidth ${node.runs.scrollWidth} > clientWidth ${node.runs.clientWidth}`, { expected: node.runs.clientWidth, actual: node.runs.scrollWidth });
    }
  }
  if (part.paint === 'operator') {
    const band = bands[0];
    if (band === undefined) {
      emit(`${path}.text.glyph`, 'operator glyph has no rendered text rect', { expected: 'one rect', actual: 0 });
      return;
    }
    const offset = part.visualOffset ?? { x: 0, y: 0 };
    const center = { x: (band.left + band.right) / 2, y: (band.top + band.bottom) / 2 };
    const target = {
      x: (node.rect.x + node.rect.width / 2) + offset.x,
      y: (node.rect.y + node.rect.height / 2) + offset.y,
    };
    if (!near(center.x, target.x, T.fit) || !near(center.y, target.y, T.fit)) {
      emit(`${path}.text.center`, `glyph center ${JSON.stringify({ x: round(center.x), y: round(center.y) })} should sit at ${JSON.stringify(target)}`, { expected: target, actual: center });
    }
  }
}

function checkDots(emit, path, node, part) {
  const dots = node.dots ?? [];
  if (dots.length !== 3) {
    emit(`${path}.dots`, `ellipsis should render three dots, measured ${dots.length}`, { expected: 3, actual: dots.length });
    return;
  }
  dots.forEach((dot, index) => {
    for (const axis of ['width', 'height']) {
      if (!near(dot[axis], part.dot, T.rect)) {
        emit(`${path}.dots[${index}].${axis}`, `dot ${index} ${axis} should be ${part.dot}, measured ${format(dot[axis])}`, { expected: part.dot, actual: dot[axis] });
      }
    }
    if (index === 0) {
      if (!near(dot.x, node.rect.x, T.rect)) {
        emit(`${path}.dots[0].x`, `first dot should start at ${node.rect.x}, measured ${format(dot.x)}`, { expected: node.rect.x, actual: dot.x });
      }
      return;
    }
    const gap = dot.x - (dots[index - 1].x + dots[index - 1].width);
    if (!near(gap, part.gap, T.rect)) {
      emit(`${path}.dots[${index}].gap`, `gap before dot ${index} should be ${part.gap}, measured ${format(gap)}`, { expected: part.gap, actual: round(gap) });
    }
  });
}

function checkWires(emit, scope, measured, fixture) {
  const placed = fixture.placed;
  const wires = placed.wires;
  if (measured.wires.length !== wires.length) {
    emit(`${scope}/wires`, `expected ${wires.length} rendered wires, measured ${measured.wires.length}`, { expected: wires.length, actual: measured.wires.length });
  }
  const ports = new Map((placed.ports ?? []).map((port) => [`${port.ref.owner}#${port.ref.name}`, port]));
  const connections = placed.connections ?? [];
  wires.forEach((wire, index) => {
    const rendered = measured.wires[index];
    const path = wireIndex(scope, index);
    if (rendered === undefined) {
      emit(path, 'placed wire has no rendered path', { expected: wire.kind, actual: 'missing' });
      return;
    }
    if (rendered.from !== wire.from) {
      emit(`${path}.from`, `data-from should be ${wire.from}, measured ${format(rendered.from)}`, { expected: wire.from, actual: rendered.from });
    }
    if (rendered.to !== wire.to) {
      emit(`${path}.to`, `data-to should be ${wire.to}, measured ${format(rendered.to)}`, { expected: wire.to, actual: rendered.to });
    }
    const points = pathPoints(rendered.d);
    if (points === undefined) {
      emit(`${path}.d`, `wire path is not a polyline: ${format(rendered.d)}`, { expected: 'M/L polyline', actual: rendered.d });
    } else {
      if (points.length !== wire.points.length) {
        emit(`${path}.d.points`, `expected ${wire.points.length} path vertices, measured ${points.length}`, { expected: wire.points.length, actual: points.length });
      } else {
        wire.points.forEach((point, vertex) => {
          for (const axis of ['x', 'y']) {
            const expected = Math.round(point[axis]);
            if (!near(points[vertex][axis], expected, T.vertex)) {
              emit(`${path}.d[${vertex}].${axis}`, `vertex ${vertex} ${axis} should be ${expected}, measured ${format(points[vertex][axis])}`, { expected, actual: points[vertex][axis] });
            }
          }
        });
        const expectedLength = polylineLength(points);
        if (!near(rendered.length, expectedLength, T.pathLength)) {
          emit(`${path}.length`, `path length should be ${format(expectedLength)}, measured ${format(rendered.length)}`, { expected: round(expectedLength), actual: round(rendered.length) });
        }
      }
    }
    const start = userPoint(measured, rendered.start);
    const end = userPoint(measured, rendered.end);
    const connection = connections[index];
    if (connection !== undefined) {
      const fromPort = ports.get(`${connection.from.owner}#${connection.from.name}`);
      const toPort = ports.get(`${connection.to.owner}#${connection.to.name}`);
      if (fromPort === undefined) {
        emit(`${path}.start.port`, `connection from ${connection.from.owner}#${connection.from.name} has no resolved port`, { expected: 'resolved port', actual: 'missing' });
      } else if (!near(start.x, fromPort.point.x, T.endpoint) || !near(start.y, fromPort.point.y, T.endpoint)) {
        emit(`${path}.start`, `stroke start ${JSON.stringify({ x: round(start.x), y: round(start.y) })} should meet port ${JSON.stringify(fromPort.point)}`, { expected: fromPort.point, actual: start });
      }
      if (toPort === undefined) {
        emit(`${path}.end.port`, `connection to ${connection.to.owner}#${connection.to.name} has no resolved port`, { expected: 'resolved port', actual: 'missing' });
      } else if (!near(end.x, toPort.point.x, T.endpoint) || !near(end.y, toPort.point.y, T.endpoint)) {
        emit(`${path}.end`, `stroke end ${JSON.stringify({ x: round(end.x), y: round(end.y) })} should meet port ${JSON.stringify(toPort.point)}`, { expected: toPort.point, actual: end });
      }
    } else {
      emit(`${path}.connection`, `no placed connection for wire ${index}`, { expected: 'connection', actual: 'missing' });
    }
    const strokeWidth = Number.parseFloat(rendered.strokeWidth);
    if (!near(strokeWidth, fixture.stroke, T.attribute)) {
      emit(`${path}.strokeWidth`, `stroke width should be ${fixture.stroke}px, measured ${format(rendered.strokeWidth)}`, { expected: `${fixture.stroke}px`, actual: rendered.strokeWidth });
    }
    const dashed = wire.kind === 'detail' || wire.kind === 'note';
    const dash = String(rendered.strokeDasharray ?? 'none');
    if (dashed) {
      const values = dash.split(/[\s,]+/).filter(Boolean).map(Number.parseFloat);
      if (values.length === 0 || values.some((value) => !(value > 0))) {
        emit(`${path}.strokeDasharray`, `${wire.kind} wire should be dashed, measured ${format(rendered.strokeDasharray)}`, { expected: 'a positive dash pattern', actual: rendered.strokeDasharray });
      }
    } else if (dash !== 'none') {
      emit(`${path}.strokeDasharray`, `${wire.kind} wire should be solid, measured ${format(rendered.strokeDasharray)}`, { expected: 'none', actual: rendered.strokeDasharray });
    }
    const color = wire.accent === true ? fixture.paint.accent : fixture.paint.ink;
    if (!sameColor(rendered.stroke, color)) {
      emit(`${path}.stroke`, `stroke should be ${color}, measured ${format(rendered.stroke)}`, { expected: color, actual: rendered.stroke });
    }
    const hasMarker = rendered.markerEnd !== null;
    if (hasMarker !== (wire.markerTip !== undefined)) {
      emit(`${path}.marker`, wire.markerTip === undefined
        ? 'wire has no placed marker tip but renders marker-end'
        : 'wire has a placed marker tip but no marker-end attribute', { expected: wire.markerTip === undefined ? 'no marker' : 'marker', actual: rendered.markerEnd });
    }
    if (wire.markerTip !== undefined && hasMarker) {
      const tip = markerTipOf(measured, rendered);
      if (tip === undefined) {
        emit(`${path}.markerTip`, 'cannot derive a marker tangent from the final path segment', { expected: wire.markerTip, actual: 'degenerate path' });
      } else if (!near(tip.x, wire.markerTip.x, T.markerTip) || !near(tip.y, wire.markerTip.y, T.markerTip)) {
        emit(`${path}.markerTip`, `marker tip ${JSON.stringify({ x: round(tip.x), y: round(tip.y) })} should be ${JSON.stringify(wire.markerTip)}`, { expected: wire.markerTip, actual: { x: round(tip.x), y: round(tip.y) } });
      }
    }
    if (wire.paintRect !== undefined) {
      const paint = wirePaint(measured, rendered);
      for (const field of ['x', 'y', 'width', 'height']) {
        if (!near(paint[field], wire.paintRect[field], T.paint)) {
          emit(`${path}.paint.${field}`, `paint ${field} should be ${format(wire.paintRect[field])}, measured ${format(paint[field])}`, { expected: wire.paintRect[field], actual: paint[field] });
        }
      }
      if (
        paint.x < -T.paint ||
        paint.y < -T.paint ||
        paint.x + paint.width > placed.width + T.paint ||
        paint.y + paint.height > placed.height + T.paint
      ) {
        emit(`${path}.paint`, `stroke and marker paint leave the ${placed.width}x${placed.height} canvas`, { expected: { width: placed.width, height: placed.height }, actual: paint });
      }
    }
  });
  for (const [index, rendered] of measured.wires.entries()) {
    if (index < wires.length) continue;
    emit(wireIndex(scope, index), 'rendered wire has no placed geometry', { expected: 'placed wire', actual: rendered.from });
  }
}

function inspect(measured, fixture) {
  const found = [];
  const emit = (path, message, detail = {}) => {
    found.push({ path, message, ...detail });
  };
  const scope = `fixture/${fixture.id}/dpr${measured.dpr}`;
  if (!checkCanvas(emit, scope, measured, fixture)) return found;
  checkMarker(emit, scope, measured, fixture);
  checkNodes(emit, scope, measured, fixture);
  checkWires(emit, scope, measured, fixture);
  return found;
}

const space = (await listTaskSpaces()).find((entry) => entry.name === CONFIG.taskSpace);
const task = space === undefined ? await taskSpace(CONFIG.taskSpace) : await taskSpace(space.id);
const taskSpaceId = task.spaceId;
console.log(JSON.stringify({ taskSpaceId }));
const diagnostics = [];
const report = (path, message, detail = {}) => diagnostics.push({ path, message, ...detail });

function pngSize(buffer) {
  if (buffer.length < 24 || buffer.readUInt32BE(0) !== 0x89504e47) return undefined;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function open(page, fixture, dpr) {
  await page.cdp('Emulation.setDeviceMetricsOverride', {
    width: fixture.placed.width,
    height: fixture.placed.height,
    deviceScaleFactor: dpr,
    mobile: false,
  });
  await page.goto(pathToFileURL(fixture.html).href);
  await page.waitForLoadState();
  await page.evaluate(async () => {
    await document.fonts.ready;
    if (document.fonts.status !== 'loaded') throw new Error('fonts did not settle');
  });
}

async function capture(page, fixture, dpr, destination) {
  const shot = await page.cdp('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width: fixture.placed.width, height: fixture.placed.height, scale: 1 },
    captureBeyondViewport: true,
  });
  const buffer = Buffer.from(shot.data, 'base64');
  await fs.mkdir(join(destination, '..'), { recursive: true });
  await fs.writeFile(destination, buffer);
  const size = pngSize(buffer);
  if (size === undefined) {
    report(`${fixture.id}/dpr${dpr}/screenshot`, 'screenshot is not a PNG', { expected: 'png', actual: buffer.length });
    return undefined;
  }
  const expected = { width: Math.round(fixture.placed.width * dpr), height: Math.round(fixture.placed.height * dpr) };
  if (size.width !== expected.width || size.height !== expected.height) {
    report(`${fixture.id}/dpr${dpr}/screenshot.size`, `screenshot should be ${expected.width}x${expected.height}, measured ${size.width}x${size.height}`, { expected, actual: size });
  }
  return size;
}

const sequences = [];
let faultResults = [];
const sceneReports = [];
await fs.mkdir(OUTPUT, { recursive: true });
try {
  const page = task.page('p1');
  for (const fixture of FIXTURES) {
    const measuredByDpr = {};
    const dprReports = {};
    for (const dpr of DPRS) {
      const directory = join(OUTPUT, fixture.id, `dpr${dpr}`);
      await open(page, fixture, dpr);
      const measured = await page.evaluate(measure);
      measured.dpr = dpr;
      measuredByDpr[dpr] = measured;
      const screenshot = join(directory, 'current.png');
      const pixels = await capture(page, fixture, dpr, screenshot);
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(join(directory, 'measurements.json'), `${JSON.stringify(measured, null, 2)}\n`);
      const found = inspect(measured, fixture);
      diagnostics.push(...found);
      if (measured.error !== undefined) report(`${fixture.id}/dpr${dpr}/measurement`, `missing measurement: ${measured.error}`, { expected: 'measurement', actual: measured.error });
      const nodes = measured.nodes ?? [];
      dprReports[dpr] = {
        screenshot: `${fixture.id}/dpr${dpr}/current.png`,
        pixels,
        measurements: `${fixture.id}/dpr${dpr}/measurements.json`,
        coverage: {
          nodes: nodes.length,
          placedNodes: fixture.placed.nodes.filter((node) => node.part.paint !== 'none').length,
          textRanges: nodes.reduce((total, node) => total + (node.text?.length ?? 0), 0),
          textLines: nodes.reduce((total, node) => total + bandsOf(node).length, 0),
          wires: measured.wires?.length ?? 0,
          markerWires: (measured.wires ?? []).filter((wire) => wire.markerEnd !== null).length,
          placedMarkerTips: fixture.placed.wires.filter((wire) => wire.markerTip !== undefined).length,
          paintBounds: fixture.placed.wires.filter((wire) => wire.paintRect !== undefined).length,
          portEndpoints: (fixture.placed.connections ?? []).length * 2,
        },
      };
      sequences.push(`${fixture.id}:${dpr}:${found.length}`);
    }
    sceneReports.push({ id: fixture.id, dprs: dprReports });
    const first = DPRS[0];
    const second = DPRS[1];
    if (measuredByDpr[first] !== undefined && measuredByDpr[second] !== undefined) {
      const emit = (path, message, detail = {}) => diagnostics.push({ path, message, ...detail });
      diff(`fixture/${fixture.id}/crossDpr`, geometryOf(measuredByDpr[second]), geometryOf(measuredByDpr[first]), emit, T.crossDpr);
    }
  }

  if (FAULT !== undefined) {
    const fixture = FIXTURES.find((entry) => entry.id === FAULT.fixture);
    if (fixture === undefined) {
      report(`fixture/${FAULT.fixture}/fault`, 'fault fixture is not in the fixture set', { expected: FAULT.fixture, actual: FIXTURES.map((entry) => entry.id) });
    } else {
      await open(page, fixture, FAULT.dpr);
      const healthy = await page.evaluate(measure);
      healthy.dpr = FAULT.dpr;
      const baseline = inspect(healthy, fixture);
      if (baseline.length > 0) {
        diagnostics.push(...baseline.map((entry) => ({ ...entry, path: `${entry.path}/fault.baseline` })));
      }
      const plan = [
        {
          name: 'endpoint',
          expected: (scope) => [`${scope}/wires[0].end`, `${scope}/wires[0].start`, `${scope}/wires[0].d`, `${scope}/wires[0].markerTip`],
          apply: () => {
            const path = document.querySelectorAll('path.atlas-wire')[0];
            if (!(path instanceof SVGPathElement)) return { error: 'no wire path' };
            const points = [...(path.getAttribute('d') ?? '').matchAll(/(-?\d*\.?\d+)\s+(-?\d*\.?\d+)/g)]
              .map((match) => ({ x: Number(match[1]), y: Number(match[2]) }));
            if (points.length < 2) return { error: 'no polyline vertices' };
            points[points.length - 1].x += 40;
            path.setAttribute('d', points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' '));
            return { changed: { selector: 'path.atlas-wire', attribute: 'd', endpoint: points[points.length - 1] } };
          },
        },
        {
          name: 'overflow-text',
          expected: (scope) => [`${scope}/nodes[output].text`, `${scope}/nodes[output].overflow`],
          apply: () => {
            const node = document.querySelector('[data-key="output"] .atlas-runs');
            if (!(node instanceof HTMLElement)) return { error: 'no output node' };
            const previous = node.textContent ?? '';
            node.textContent = 'W'.repeat(240);
            return { changed: { selector: '[data-key="output"] .atlas-runs', text: 240, previous } };
          },
        },
        {
          name: 'marker-refX',
          expected: (scope) => [`${scope}/wires[0].markerTip`, `${scope}/marker.refX`],
          apply: () => {
            const marker = document.querySelector('#atlas-arrow-ink');
            if (!(marker instanceof Element)) return { error: 'no marker' };
            const previous = marker.getAttribute('refX');
            marker.setAttribute('refX', '0');
            return { changed: { selector: '#atlas-arrow-ink', attribute: 'refX', previous, value: '0' } };
          },
        },
      ];
      const results = [];
      for (const fault of plan) {
        const scope = `fixture/${fixture.id}/dpr${FAULT.dpr}`;
        const outcome = await page.evaluate((source) => {
          const run = new Function(`return (${source})`)();
          return run();
        }, fault.apply.toString());
        const directory = join(OUTPUT, 'faults', fault.name, `dpr${FAULT.dpr}`);
        if (outcome?.error !== undefined) {
          report(`${scope}/fault/${fault.name}`, `could not inject ${fault.name}: ${outcome.error}`, { expected: 'injected fault', actual: outcome.error });
          results.push({ name: fault.name, detected: false, injected: false });
          continue;
        }
        const measured = await page.evaluate(measure);
        measured.dpr = FAULT.dpr;
        await capture(page, fixture, FAULT.dpr, join(directory, 'fault.png'));
        await fs.mkdir(directory, { recursive: true });
        await fs.writeFile(join(directory, 'fault-measurements.json'), `${JSON.stringify(measured, null, 2)}\n`);
        const found = inspect(measured, fixture);
        const targets = fault.expected(scope);
        const detected = found.filter((entry) => targets.some((target) => entry.path.startsWith(target)));
        if (detected.length === 0) {
          report(`${scope}/fault/${fault.name}.undetected`, `${fault.name} fault was not detected by the browser checks`, { expected: targets, actual: found.map((entry) => entry.path) });
        }
        await open(page, fixture, FAULT.dpr);
        const restored = await page.evaluate(measure);
        restored.dpr = FAULT.dpr;
        const restoredFaults = inspect(restored, fixture);
        await capture(page, fixture, FAULT.dpr, join(directory, 'restored.png'));
        for (const entry of restoredFaults) {
          diagnostics.push({ ...entry, path: `${entry.path}/fault/${fault.name}.restore` });
        }
        results.push({
          name: fault.name,
          injected: true,
          detected: detected.length > 0,
          diagnostics: detected.map((entry) => entry.path),
          restored: restoredFaults.length === 0,
          screenshot: `faults/${fault.name}/dpr${FAULT.dpr}/fault.png`,
          restoredScreenshot: `faults/${fault.name}/dpr${FAULT.dpr}/restored.png`,
          changed: outcome?.changed,
        });
      }
      sequences.push(`faults:${results.map((entry) => `${entry.name}:${entry.detected}:${entry.restored}`).join(',')}`);
      faultResults = results;
    }
  }
} finally {
  await task.finish({ keep: [] });
}

const browserReport = {
  schema: 'llm-arch-diagram.browser-contract/1',
  dprs: DPRS,
  fixtures: FIXTURES.map((fixture) => ({
    id: fixture.id,
    width: fixture.placed.width,
    height: fixture.placed.height,
    nodes: fixture.placed.nodes.filter((node) => node.part.paint !== 'none').length,
    wires: fixture.placed.wires.length,
  })),
  faults: faultResults,
  scenes: sceneReports,
  diagnostics,
  sequences,
};
await fs.writeFile(join(OUTPUT, 'browser-report.json'), `${JSON.stringify(browserReport, null, 2)}\n`);
console.log(JSON.stringify({ finished: taskSpaceId, diagnostics: diagnostics.length }));
