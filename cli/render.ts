#!/usr/bin/env node
/**
 * JSON to standalone HTML.
 *
 * The file boundary is where unknown data enters: the CLI reads one JSON
 * `DiagramDoc`, parses it with `parseDiagram`, and renders it with
 * `renderDiagram`. It owns no layout rule. A rejected document exits 1 and
 * prints every diagnostic with its stable code and document path.
 *
 * Usage: atlas-diagram <input.json|-> [output.html|-]
 */

import { readFileSync, writeFileSync } from 'node:fs';

import { DiagramError, parseDiagram, renderDiagram } from '../src/index.ts';

const USAGE = `Usage: atlas-diagram <input.json|-> [output.html|-]

Reads a JSON DiagramDoc and writes one standalone HTML file.
Use "-" for stdin or stdout. With no output argument the HTML goes to stdout.`;

function readInput(path: string | undefined): string {
  if (path === undefined || path === '-') return readFileSync(0, 'utf8');
  return readFileSync(path, 'utf8');
}

function main(argv: readonly string[]): number {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }

  const [inputPath, outputPath, ...rest] = argv;
  if (rest.length > 0) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }

  let input: unknown;
  try {
    input = JSON.parse(readInput(inputPath));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`atlas-diagram: cannot read JSON: ${message}\n`);
    return 1;
  }

  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    process.stderr.write('atlas-diagram: field.invalid at <root>: expected an object\n');
    return 1;
  }

  try {
    const html = renderDiagram(parseDiagram(input)).html;
    if (outputPath === undefined || outputPath === '-') {
      process.stdout.write(html);
    } else {
      writeFileSync(outputPath, html);
    }
    return 0;
  } catch (error) {
    if (error instanceof DiagramError) {
      for (const diagnostic of error.diagnostics) {
        process.stderr.write(
          `atlas-diagram: ${diagnostic.code} at ${diagnostic.path || '<root>'}: ${diagnostic.message}\n`,
        );
      }
      return 1;
    }
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`atlas-diagram: ${message}\n`);
    return 1;
  }
}

process.exit(main(process.argv.slice(2)));
