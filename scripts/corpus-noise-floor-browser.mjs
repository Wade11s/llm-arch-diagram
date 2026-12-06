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

async function capture(source, destination, expected) {
  await page.goto(pathToFileURL(source).href);
  await page.waitForLoadState();
  await page.evaluate(async () => { await document.fonts.ready; });
  const canvas = await page.evaluate(() => {
    const element = document.querySelector('#canvas');
    if (!(element instanceof Element)) throw new Error('reference canvas not found');
    const rect = element.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
  if (Math.abs(canvas.width - expected.width) > 1 || Math.abs(canvas.height - expected.height) > 1) {
    throw new Error(`canvas mismatch: expected ${expected.width}x${expected.height}, got ${canvas.width}x${canvas.height}`);
  }
  const result = await page.cdp('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width: canvas.width, height: canvas.height, scale: 1 },
    captureBeyondViewport: true,
  });
  await fs.writeFile(destination, Buffer.from(result.data, 'base64'));
  return canvas;
}

console.log(JSON.stringify({ taskSpaceId: task.spaceId, viewport: CONFIG.viewport, samples: CONFIG.samples.length }));
for (const [index, sample] of CONFIG.samples.entries()) {
  await fs.mkdir(sample.output, { recursive: true });
  const canvas = await capture(sample.reference, `${sample.output}/reference.png`, sample.canvas);
  console.log(JSON.stringify({ index: index + 1, slug: sample.slug, canvas }));
}
