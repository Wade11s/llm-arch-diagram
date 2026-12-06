#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const USAGE = 'Usage: render.mjs <doc.json> [out.html]';

function phaseOf(cwd) {
  try {
    return readFileSync(join(cwd, '.phase'), 'utf8').trim() === 'edit' ? 'edit' : 'author';
  } catch {
    return 'author';
  }
}

function nextNumber(dir) {
  if (!existsSync(dir)) return 1;
  let highest = 0;
  for (const name of readdirSync(dir)) {
    const match = /^(\d+)\.json$/.exec(name);
    if (match !== null) highest = Math.max(highest, Number(match[1]));
  }
  return highest + 1;
}

function parseDiagnostics(stderr) {
  const found = [];
  for (const line of stderr.split('\n')) {
    const match = /^llm-arch-diagram: (\S+) at (\S+): (.*)$/.exec(line.replace(/\r$/, ''));
    if (match !== null) {
      found.push({ code: match[1], path: match[2], message: match[3] });
    }
  }
  return found;
}

function main(argv) {
  if (argv.length === 0 || argv.length > 2) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }

  const [input, output] = argv;
  const cwd = process.cwd();
  const phase = phaseOf(cwd);
  const dir = join(cwd, 'renders', phase);
  mkdirSync(dir, { recursive: true });

  const n = nextNumber(dir);
  const stem = String(n).padStart(3, '0');
  try {
    copyFileSync(input, join(dir, `${stem}.json`));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`render.mjs: cannot read ${input}: ${message}\n`);
    return 1;
  }

  const cli = process.env.LLM_ARCH_CLI ?? join(cwd, 'node_modules', '.bin', 'llm-arch-diagram');
  const started = Date.now();
  const result = spawnSync(cli, argv, { cwd, stdio: ['inherit', 'pipe', 'pipe'] });
  const ms = Date.now() - started;

  const stdout = result.stdout ?? Buffer.alloc(0);
  const stderr = result.stderr ?? Buffer.alloc(0);
  const stderrText = result.error === undefined
    ? stderr.toString('utf8')
    : `${stderr.toString('utf8')}${result.error.message}\n`;
  const exit = result.status ?? 1;

  const diagnostics = parseDiagnostics(stderrText);
  const log = {
    n,
    phase,
    at: new Date().toISOString(),
    exit,
    ms,
    args: argv,
    stdout: stdout.toString('utf8'),
    stderr: stderrText,
    diagnostics,
  };
  writeFileSync(join(dir, `${stem}.log`), `${JSON.stringify(log, null, 2)}\n`);

  if (exit === 0) {
    const html = output !== undefined && output !== '-' && existsSync(output)
      ? readFileSync(output, 'utf8')
      : stdout.toString('utf8');
    writeFileSync(join(dir, `${stem}.html`), html);
  }

  process.stdout.write(stdout);
  process.stderr.write(stderrText);
  return exit;
}

process.exitCode = main(process.argv.slice(2));
