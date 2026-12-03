/**
 * Plain Node half of `bun run consumer:check`.
 *
 * Runs inside the throwaway consumer with only the installed tarball on the
 * path: the root and the DiagramComponents subpath, the parser, the checks,
 * and two renders of each example. It reads JSON documents written by the
 * check and compares bytes with `examples/out/`.
 *
 * Usage: node render.mjs <expected-html-dir> <slug>...
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import * as root from 'atlas-diagram';
import { DiagramComponents } from 'atlas-diagram/components/DiagramComponents';

const [expectedDir, ...slugs] = process.argv.slice(2);
if (expectedDir === undefined || slugs.length === 0) {
  throw new Error('usage: node render.mjs <expected-html-dir> <slug>...');
}

for (const name of ['checkDiagram', 'parseDiagram', 'renderDiagram', 'diagram', 'detail', 'note']) {
  if (typeof root[name] !== 'function') throw new Error(`missing root export: ${name}`);
}
if (DiagramComponents.diagram !== root.diagram) {
  throw new Error('DiagramComponents.diagram is not the root diagram');
}
const CONSTRUCTORS = [
  'br',
  'detail',
  'diagram',
  'em',
  'junction',
  'moe',
  'note',
  'operation',
  'residual',
  'row',
  'stack',
  'swiglu',
];
for (const name of CONSTRUCTORS) {
  if (typeof DiagramComponents[name] !== 'function') {
    throw new Error(`DiagramComponents subpath is missing ${name}`);
  }
}

mkdirSync('out', { recursive: true });
for (const slug of slugs) {
  const json = readFileSync(join('docs', `${slug}.json`), 'utf8');
  const doc = root.parseDiagram(JSON.parse(json));

  const diagnostics = root.checkDiagram(doc);
  if (diagnostics.length > 0) {
    throw new Error(`${slug}: ${JSON.stringify(diagnostics, null, 2)}`);
  }

  const first = root.renderDiagram(doc).html;
  const second = root.renderDiagram(root.parseDiagram(JSON.parse(json))).html;
  if (first !== second) throw new Error(`${slug}: render is not byte deterministic`);

  const expected = readFileSync(join(expectedDir, `${slug}.html`), 'utf8');
  if (first !== expected) throw new Error(`${slug}: bytes differ from examples/out`);

  writeFileSync(join('out', `${slug}.html`), first);
  console.log(
    `plain-node ${slug}: 0 diagnostics, deterministic, ${Buffer.byteLength(first)} bytes, matches examples/out`,
  );
}
