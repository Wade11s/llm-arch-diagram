// Runs inside ego-browser. CONFIG is prepended by scripts/corpus-scene.ts.
// Measures every element under #canvas with getBoundingClientRect and
// getComputedStyle, then writes one raw scene JSON per slug.
const fs = await import('node:fs/promises');
const { pathToFileURL } = await import('node:url');

const existing = (await listTaskSpaces()).find((space) => space.name === CONFIG.taskSpace);
const task = existing ? await taskSpace(existing.id) : await taskSpace(CONFIG.taskSpace);
const page = task.page('p1');

await page.cdp('Emulation.setDeviceMetricsOverride', {
  width: CONFIG.viewport.width,
  height: CONFIG.viewport.height,
  deviceScaleFactor: 1,
  mobile: false,
});

function extract() {
  const canvas = document.querySelector('#canvas');
  if (!(canvas instanceof Element)) throw new Error('reference canvas not found');
  const origin = canvas.getBoundingClientRect();
  const all = [canvas, ...canvas.querySelectorAll('*')];
  const index = new Map(all.map((element, position) => [element, position]));
  const round = (value) => Math.round(value * 100) / 100;
  const text = (value) => (value ?? '').replace(/\s+/g, ' ').trim();
  const parentOf = (element) => {
    for (let node = element.parentElement; node !== null; node = node.parentElement) {
      if (index.has(node)) return index.get(node);
    }
    return null;
  };
  const ownText = (element) => {
    let value = '';
    for (const child of element.childNodes) {
      if (child.nodeType === 3) value += child.nodeValue ?? '';
    }
    return text(value);
  };
  const inDefs = (element) => {
    for (let node = element; node !== null; node = node.parentElement) {
      if (node.tagName.toLowerCase() === 'defs' || node.tagName.toLowerCase() === 'marker') return true;
    }
    return false;
  };
  const paths = [];
  const elements = [];
  for (const element of all) {
    if (inDefs(element) && element !== canvas) continue;
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const tag = element.tagName.toLowerCase();
    const width = Math.abs(box.width);
    const height = Math.abs(box.height);
    const visible = style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0;
    const record = {
      i: index.get(element),
      parent: element === canvas ? null : parentOf(element),
      tag,
      id: element.id === '' ? null : element.id,
      cls: element.getAttribute('class'),
      rect: [round(box.left - origin.left), round(box.top - origin.top), round(width), round(height)],
      style: {
        color: style.color,
        background: style.backgroundColor,
        borderWidth: style.borderTopWidth,
        borderColor: style.borderTopColor,
        borderStyle: style.borderTopStyle,
        radius: style.borderTopLeftRadius,
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
        letterSpacing: style.letterSpacing,
        textAlign: style.textAlign,
        position: style.position,
        display: style.display,
        opacity: style.opacity,
        zIndex: style.zIndex,
        transform: style.transform === 'none' ? null : style.transform,
        whiteSpace: style.whiteSpace,
      },
      text: ownText(element),
      innerText: text(element.innerText ?? element.textContent),
      visible,
      children: element.children.length,
    };
    const svg = ['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text'].includes(tag);
    if (svg) {
      record.fill = element.getAttribute('fill') ?? style.fill;
      record.stroke = element.getAttribute('stroke') ?? style.stroke;
      record.strokeWidth = element.getAttribute('stroke-width') ?? style.strokeWidth;
      record.dash = element.getAttribute('stroke-dasharray') ?? style.strokeDasharray;
      record.markerStart = element.getAttribute('marker-start') ?? style.markerStart;
      record.markerEnd = element.getAttribute('marker-end') ?? style.markerEnd;
    }
    if (tag === 'path') {
      record.d = element.getAttribute('d') ?? '';
      paths.push(record.i);
    }
    if (tag === 'rect' || tag === 'circle' || tag === 'ellipse' || tag === 'line' || tag === 'polyline' || tag === 'polygon' || tag === 'text') {
      record.attrs = {};
      for (const name of ['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2', 'points', 'd', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'marker-start', 'marker-end', 'text-anchor', 'font-size', 'font-weight', 'font-family', 'transform']) {
        const value = element.getAttribute(name);
        if (value !== null) record.attrs[name] = value;
      }
    }
    elements.push(record);
  }
  const markers = [];
  for (const marker of canvas.querySelectorAll('marker')) {
    const defs = marker.querySelector('path');
    const box = marker.getBoundingClientRect();
    markers.push({
      id: marker.id === '' ? null : marker.id,
      markerWidth: marker.getAttribute('markerWidth'),
      markerHeight: marker.getAttribute('markerHeight'),
      refX: marker.getAttribute('refX'),
      refY: marker.getAttribute('refY'),
      orient: marker.getAttribute('orient'),
      units: marker.getAttribute('markerUnits'),
      d: defs?.getAttribute('d') ?? null,
      fill: defs?.getAttribute('fill') ?? null,
      viewBox: marker.getAttribute('viewBox'),
      rect: [round(box.left - origin.left), round(box.top - origin.top), round(box.width), round(box.height)],
    });
  }
  const body = getComputedStyle(document.body);
  return {
    canvas: { width: round(origin.width), height: round(origin.height) },
    meta: [...document.querySelectorAll('meta')].map((meta) => ({ name: meta.getAttribute('name'), content: meta.getAttribute('content') })),
    title: text(document.title),
    body: { fontFamily: body.fontFamily, fontSize: body.fontSize, color: body.color, background: body.backgroundColor },
    elements,
    markers,
  };
}

console.log(JSON.stringify({ taskSpaceId: task.spaceId, viewport: CONFIG.viewport, samples: CONFIG.samples.length }));
for (const [position, sample] of CONFIG.samples.entries()) {
  await page.goto(pathToFileURL(sample.html).href);
  await page.waitForLoadState();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const scene = await page.evaluate(extract);
  if (Math.abs(scene.canvas.width - sample.canvas.width) > 1 || Math.abs(scene.canvas.height - sample.canvas.height) > 1) {
    throw new Error(`${sample.slug}: canvas mismatch, expected ${sample.canvas.width}x${sample.canvas.height}, got ${scene.canvas.width}x${scene.canvas.height}`);
  }
  await fs.mkdir(sample.output, { recursive: true });
  await fs.writeFile(`${sample.output}/raw.json`, JSON.stringify(scene));
  console.log(JSON.stringify({ index: position + 1, slug: sample.slug, elements: scene.elements.length, markers: scene.markers.length }));
}
