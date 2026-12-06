#!/usr/bin/env node

import { readFileSync, writeFileSync } from 'node:fs';

import { DiagramError, parseDiagram, renderDiagram } from '../src/index.ts';
import { verifyHtml } from '../src/verify.ts';

const USAGE = `Usage: llm-arch-diagram <input.json|-> [output.html|-]
       llm-arch-diagram verify <input.html>
       llm-arch-diagram --help

Reads a JSON DiagramDoc and writes one standalone HTML file.
Use "-" for stdin or stdout. With no output argument the HTML goes to stdout.
The verify command checks a rendered HTML file and exits 1 on any finding.`;

function verify(inputPath: string): number {
  let html: string;
  try {
    html = readFileSync(inputPath, 'utf8');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`llm-arch-diagram: cannot read HTML: ${message}\n`);
    return 1;
  }
  const { diagnostics } = verifyHtml(html);
  for (const diagnostic of diagnostics) {
    process.stderr.write(
      `llm-arch-diagram: ${diagnostic.code} at ${diagnostic.path || '<root>'}: ${diagnostic.message}\n`,
    );
  }
  return diagnostics.length === 0 ? 0 : 1;
}

function readInput(path: string | undefined): string {
  if (path === undefined || path === '-') return readFileSync(0, 'utf8');
  return readFileSync(path, 'utf8');
}

function main(argv: readonly string[]): number {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }

  if (argv[0] === 'verify') {
    const target = argv[1];
    if (argv.length !== 2 || target === undefined || target.startsWith('-')) {
      process.stderr.write(`${USAGE}\n`);
      return 2;
    }
    return verify(target);
  }

  const [inputPath, outputPath] = argv;
  const unknownOption = argv.some((argument) => argument.startsWith('-') && argument !== '-');
  if (inputPath === undefined || unknownOption || argv.length > 2) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }

  let input: unknown;
  try {
    input = JSON.parse(readInput(inputPath));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`llm-arch-diagram: cannot read JSON: ${message}\n`);
    return 1;
  }

  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    process.stderr.write('llm-arch-diagram: field.invalid at <root>: expected an object\n');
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
          `llm-arch-diagram: ${diagnostic.code} at ${diagnostic.path || '<root>'}: ${diagnostic.message}\n`,
        );
      }
      return 1;
    }
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`llm-arch-diagram: ${message}\n`);
    return 1;
  }
}

// `exitCode` lets the stdout pipe drain; `process.exit` can truncate a document
// larger than the pipe buffer.
process.exitCode = main(process.argv.slice(2));
