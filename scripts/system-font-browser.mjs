const fs = await import('node:fs/promises');
const existing = (await listTaskSpaces()).find((space) => space.name === CONFIG.taskSpace);
const task = existing ? await taskSpace(existing.id) : await taskSpace(CONFIG.taskSpace);
const page = task.page('p1');
await page.goto('data:text/html,<html><body>font metrics</body></html>');
const result = await page.evaluate(async () => {
  await document.fonts.ready;
  const context = document.createElement('canvas').getContext('2d');
  if (!context) throw new Error('2d canvas unavailable');
  const codePoints = [];
  for (let code = 32; code <= 126; code++) codePoints.push(code);
  for (let code = 160; code <= 255; code++) codePoints.push(code);
  for (const code of [8226, 8230, 215, 8211, 8212, 8216, 8217, 8220, 8221, 8593, 8595]) codePoints.push(code);
  const weights = { 400: {}, 700: {} };
  const metrics = {};
  const glyphs = {};
  for (const weight of [400, 700]) {
    context.font = `${weight} 1000px -apple-system, "Helvetica Neue", Arial, sans-serif`;
    const sample = context.measureText('H');
    metrics[weight] = {
      ascent: sample.fontBoundingBoxAscent,
      descent: sample.fontBoundingBoxDescent,
    };
    for (const code of codePoints) weights[weight][String.fromCodePoint(code)] = Math.round(context.measureText(String.fromCodePoint(code)).width);
  }
  context.font = '400 1000px -apple-system, "Helvetica Neue", Arial, sans-serif';
  for (const glyph of ['+', '×']) {
    const measured = context.measureText(glyph);
    glyphs[glyph] = {
      ascent: measured.actualBoundingBoxAscent,
      descent: measured.actualBoundingBoxDescent,
      left: measured.actualBoundingBoxLeft,
      right: measured.actualBoundingBoxRight,
    };
  }
  return {
    font: '-apple-system, "Helvetica Neue", Arial, sans-serif',
    source: 'Chromium Canvas measureText with the reference DOM system font stack',
    unitsPerEm: 1000,
    fallbackAdvance: 1000,
    metrics,
    glyphs,
    weights,
    userAgent: navigator.userAgent,
  };
});
await fs.writeFile(CONFIG.output, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ taskSpaceId: task.spaceId, output: CONFIG.output }));
