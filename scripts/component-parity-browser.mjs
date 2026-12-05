const fs = await import('node:fs/promises');
const { pathToFileURL } = await import('node:url');

const existing = (await listTaskSpaces()).find((space) => space.name === CONFIG.taskSpace);
const task = existing ? await taskSpace(existing.id) : await taskSpace(CONFIG.taskSpace);
const page = task.page('p1');

await page.cdp('Emulation.setDeviceMetricsOverride', {
  width: CONFIG.viewport.width,
  height: CONFIG.viewport.height,
  deviceScaleFactor: CONFIG.viewport.dpr,
  mobile: false,
});

async function open(source) {
  await page.goto(pathToFileURL(source).href);
  await page.waitForLoadState();
  await page.evaluate(async () => { await document.fonts.ready; });
}

async function capture(destination, canvas) {
  const result = await page.cdp('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width: canvas.width, height: canvas.height, scale: 1 },
    captureBeyondViewport: true,
  });
  await fs.writeFile(destination, Buffer.from(result.data, 'base64'));
}

const MEASURE_HELPERS = `
  const canvas = document.querySelector(KIND === 'reference' ? '#canvas' : 'main.atlas');
  if (!(canvas instanceof Element)) throw new Error('diagram canvas not found');
  const canvasRect = canvas.getBoundingClientRect();
  const normal = (value) => (value ?? '').replace(/\\s+/g, ' ').trim();
  const rectOf = (rect) => ({
    x: rect.x - canvasRect.x,
    y: rect.y - canvasRect.y,
    width: rect.width,
    height: rect.height,
  });
  const textRanges = (element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const rows = [];
    let node;
    while ((node = walker.nextNode())) {
      if (!normal(node.textContent)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const style = getComputedStyle(node.parentElement);
      rows.push({
        text: node.textContent,
        rect: rectOf(range.getBoundingClientRect()),
        lines: [...range.getClientRects()].map(rectOf),
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
      });
    }
    return rows;
  };
  const measure = (element, index) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const svg = element instanceof SVGElement;
    const base = {
      index,
      key: element.getAttribute('data-key') ?? element.id ?? element.tagName.toLowerCase() + '-' + index,
      tag: element.tagName.toLowerCase(),
      classes: element.getAttribute('class') ?? '',
      text: svg ? undefined : normal(element.textContent),
      rect: rectOf(rect),
      domOrder: index,
      style: {
        color: style.color,
        background: style.backgroundColor,
        fill: style.fill,
        stroke: style.stroke,
        strokeWidth: style.strokeWidth,
        strokeLinecap: style.strokeLinecap,
        strokeLinejoin: style.strokeLinejoin,
        dasharray: style.strokeDasharray,
        dashoffset: style.strokeDashoffset,
        markerEnd: style.markerEnd,
        borderTopWidth: style.borderTopWidth,
        borderRightWidth: style.borderRightWidth,
        borderBottomWidth: style.borderBottomWidth,
        borderLeftWidth: style.borderLeftWidth,
        borderStyle: style.borderStyle,
        radius: style.borderRadius,
        radiusTopLeft: style.borderTopLeftRadius,
        radiusTopRight: style.borderTopRightRadius,
        radiusBottomRight: style.borderBottomRightRadius,
        radiusBottomLeft: style.borderBottomLeftRadius,
        font: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
        letterSpacing: style.letterSpacing,
        padding: style.padding,
        textAlign: style.textAlign,
        display: style.display,
        alignItems: style.alignItems,
        justifyContent: style.justifyContent,
        transform: style.transform,
        zIndex: style.zIndex,
      },
      svg: svg ? {
        d: element.getAttribute('d') ?? undefined,
        x: element.getAttribute('x') ?? undefined,
        y: element.getAttribute('y') ?? undefined,
        width: element.getAttribute('width') ?? undefined,
        height: element.getAttribute('height') ?? undefined,
        rx: element.getAttribute('rx') ?? undefined,
        ry: element.getAttribute('ry') ?? undefined,
        viewBox: element.getAttribute('viewBox') ?? undefined,
        refX: element.getAttribute('refX') ?? undefined,
        refY: element.getAttribute('refY') ?? undefined,
        markerWidth: element.getAttribute('markerWidth') ?? undefined,
        markerHeight: element.getAttribute('markerHeight') ?? undefined,
        markerUnits: element.getAttribute('markerUnits') ?? undefined,
        orient: element.getAttribute('orient') ?? undefined,
        bbox: typeof element.getBBox === 'function' ? (() => {
          const box = element.getBBox();
          return { x: box.x, y: box.y, width: box.width, height: box.height };
        })() : undefined,
        length: typeof element.getTotalLength === 'function' ? element.getTotalLength() : undefined,
        start: typeof element.getPointAtLength === 'function' ? (() => {
          const point = element.getPointAtLength(0);
          return { x: point.x, y: point.y };
        })() : undefined,
        end: typeof element.getPointAtLength === 'function' ? (() => {
          const point = element.getPointAtLength(element.getTotalLength());
          return { x: point.x, y: point.y };
        })() : undefined,
      } : undefined,
      textRanges: svg ? [] : textRanges(element),
      overflow: svg ? false : element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1,
    };
    return base;
  };
  const resolve = (spec) => {
    if (spec.selector === undefined) return { missing: spec };
    const all = [...document.querySelectorAll(spec.selector)];
    const filtered = spec.text === undefined ? all : all.filter((element) => normal(element.textContent).includes(normal(spec.text)));
    const element = filtered[spec.occurrence ?? 0];
    return element ? measure(element, [...document.querySelectorAll('*')].indexOf(element)) : { missing: spec };
  };
`;

async function measureTargets(kind, targets) {
  return page.evaluate(new Function('ARGS', `const KIND = ARGS.kind; const TARGETS = ARGS.targets; ${MEASURE_HELPERS}
    return {
      canvas: { width: canvasRect.width, height: canvasRect.height },
      devicePixelRatio,
      targets: TARGETS.map((target) => ({ id: target.id, family: target.family, margin: target.margin, measurement: resolve(target[KIND]) })),
    };
  `), { kind, targets });
}

async function measureFixture() {
  return page.evaluate(new Function('KIND', `${MEASURE_HELPERS}
    const elements = [...document.querySelectorAll('[data-key], .atlas-wires path, marker')];
    return {
      canvas: { width: canvasRect.width, height: canvasRect.height },
      devicePixelRatio,
      elements: elements.map((element, index) => measure(element, index)),
    };
  `), 'current');
}

console.log(JSON.stringify({ taskSpaceId: task.spaceId, viewport: CONFIG.viewport }));
for (const sample of CONFIG.samples) {
  await fs.mkdir(sample.output, { recursive: true });
  await open(sample.reference);
  const reference = await measureTargets('reference', sample.targets);
  await capture(`${sample.output}/reference.png`, reference.canvas);
  await open(sample.current);
  const current = await measureTargets('current', sample.targets);
  await page.cdp('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width: current.canvas.width, height: current.canvas.height, scale: 1 },
    captureBeyondViewport: true,
  });
  await capture(`${sample.output}/current.png`, current.canvas);
  await capture(`${sample.output}/current-repeat.png`, current.canvas);
  await fs.writeFile(
    `${sample.output}/measurements.json`,
    JSON.stringify({ sample: sample.slug, viewport: CONFIG.viewport, reference, current }, null, 2) + '\n',
  );
  console.log(JSON.stringify({
    sample: sample.slug,
    dpr: current.devicePixelRatio,
    matched: current.targets.filter((target) => !target.measurement.missing).length,
    missing: [...reference.targets, ...current.targets].filter((target) => target.measurement.missing).map((target) => target.id),
  }));
}

for (const fixture of CONFIG.fixtures) {
  const output = `${CONFIG.fixtureOutput}/${fixture.id}`;
  await fs.mkdir(output, { recursive: true });
  await open(fixture.html);
  const measurement = await measureFixture();
  await capture(`${output}/current.png`, measurement.canvas);
  await capture(`${output}/current-repeat.png`, measurement.canvas);
  await fs.writeFile(`${output}/measurements.json`, JSON.stringify(measurement, null, 2) + '\n');
}
