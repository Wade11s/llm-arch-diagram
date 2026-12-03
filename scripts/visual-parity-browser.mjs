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

async function measure(source, kind) {
  await page.goto(pathToFileURL(source).href);
  await page.waitForLoadState();
  await page.evaluate(async () => { await document.fonts.ready; });
  return page.evaluate((pageKind) => {
    const canvas = document.querySelector(pageKind === 'reference' ? '#canvas' : 'main.atlas, [data-atlas-canvas], #canvas, main');
    if (!(canvas instanceof Element)) throw new Error('diagram canvas not found');
    const canvasRect = canvas.getBoundingClientRect();
    const selector = pageKind === 'reference'
      ? '[id], .box, .label, .title, .badge, .circle, svg rect, svg path'
      : '[data-key], [id], .atlas-node, .box, .label, .title, .badge, .circle, .atlas-wires path';
    const elements = [...new Set(document.querySelectorAll(selector))].map((element, index) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const svg = element instanceof SVGElement;
      return {
        index,
        key: element.getAttribute('data-key') ?? element.id ?? `${element.tagName.toLowerCase()}-${index}`,
        id: element.id || undefined,
        tag: element.tagName.toLowerCase(),
        classes: element.getAttribute('class') ?? '',
        text: svg ? undefined : (element.textContent ?? '').replace(/\s+/g, ' ').trim(),
        rect: {
          x: rect.x - canvasRect.x,
          y: rect.y - canvasRect.y,
          width: rect.width,
          height: rect.height,
        },
        style: svg ? {
          fill: style.fill,
          stroke: style.stroke,
          strokeWidth: style.strokeWidth,
          dasharray: element.getAttribute('stroke-dasharray') ?? style.strokeDasharray,
          d: element.getAttribute('d') ?? undefined,
        } : {
          color: style.color,
          background: style.backgroundColor,
          border: style.border,
          radius: style.borderRadius,
          font: style.fontFamily,
          fontSize: style.fontSize,
          fontWeight: style.fontWeight,
          lineHeight: style.lineHeight,
        },
        overflow: svg ? false : element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1,
      };
    });
    return {
      canvas: { width: canvasRect.width, height: canvasRect.height },
      body: {
        scrollWidth: document.body.scrollWidth,
        scrollHeight: document.body.scrollHeight,
      },
      elements,
    };
  }, kind);
}

async function capture(destination, canvas) {
  const result = await page.cdp('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width: canvas.width, height: canvas.height, scale: 1 },
    captureBeyondViewport: true,
  });
  await fs.writeFile(destination, Buffer.from(result.data, 'base64'));
}

console.log(JSON.stringify({ taskSpaceId: task.spaceId, viewport: CONFIG.viewport }));
for (const sample of CONFIG.samples) {
  await fs.mkdir(sample.output, { recursive: true });
  const reference = await measure(sample.reference, 'reference');
  await capture(`${sample.output}/reference.png`, reference.canvas);
  const current = await measure(sample.current, 'current');
  // Warm the compositor before the two captures used for raster stability.
  await page.cdp('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width: current.canvas.width, height: current.canvas.height, scale: 1 },
    captureBeyondViewport: true,
  });
  await capture(`${sample.output}/current.png`, current.canvas);
  await capture(`${sample.output}/current-repeat.png`, current.canvas);
  await fs.writeFile(
    `${sample.output}/geometry.json`,
    JSON.stringify({ sample: sample.slug, viewport: CONFIG.viewport, reference, current }, null, 2) + '\n',
  );
  console.log(JSON.stringify({
    sample: sample.slug,
    reference: reference.canvas,
    current: current.canvas,
    currentOverflow: current.elements.filter((element) => element.overflow).map((element) => element.key),
  }));
}
