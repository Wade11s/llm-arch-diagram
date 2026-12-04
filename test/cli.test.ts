import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { llama3_8b } from '../examples/llama-3-8b.ts';
import { diagram, operation, parseDiagram, renderDiagram } from '../src/index.ts';

const PALETTE = { title: '#0076ba', accent: '#ee220c', repeat: '#ff968d' };

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'cli', 'render.ts');
const workspace = mkdtempSync(join(tmpdir(), 'atlas-cli-'));

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

interface Run {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

async function run(args: readonly string[], stdin?: string): Promise<Run> {
  const proc =
    stdin === undefined
      ? Bun.spawn([process.execPath, CLI, ...args], { stdout: 'pipe', stderr: 'pipe' })
      : Bun.spawn([process.execPath, CLI, ...args], {
          stdout: 'pipe',
          stderr: 'pipe',
          stdin: new Blob([stdin]),
        });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout, stderr };
}

function fixture(name: string, value: unknown): string {
  const file = join(workspace, name);
  writeFileSync(file, JSON.stringify(value));
  return file;
}

function hostileDoc(): string {
  return JSON.stringify(
    diagram({
      id: 'hostile',
      title: ['<D&>'],
      palette: PALETTE,
      main: [
        operation({
          id: 'evil',
          role: 'generic',
          label: ['<script>alert("x")&\'</script>'],
        }),
      ],
    }),
  );
}

describe('CLI', () => {
  test('valid JSON renders the same bytes across two processes and matches the in-process renderer', async () => {
    const file = fixture('llama.json', JSON.parse(JSON.stringify(llama3_8b)));
    const first = await run([file]);
    const second = await run([file]);
    const expected = renderDiagram(parseDiagram(JSON.parse(JSON.stringify(llama3_8b)))).html;

    expect(first.code).toBe(0);
    expect(first.stderr).toBe('');
    expect(second.code).toBe(0);
    expect(second.stdout).toBe(first.stdout);
    expect(first.stdout).toBe(expected);
    expect(first.stdout).toContain('Llama 3 (<em>8B</em>)');
  });

  test('the output path writes the same standalone document, and stdin is accepted', async () => {
    const source = fixture('llama-again.json', JSON.parse(JSON.stringify(llama3_8b)));
    const out = join(workspace, 'llama.html');
    const written = await run([source, out]);
    const piped = await run(['-'], readFileSync(source, 'utf8'));

    expect(written.code).toBe(0);
    expect(piped.code).toBe(0);
    expect(readFileSync(out, 'utf8')).toBe(piped.stdout);
    expect(written.stdout).toBe('');
  });

  test('a document larger than one pipe buffer arrives whole on stdout', async () => {
    const main = Array.from({ length: 240 }, (_, index) =>
      operation({
        id: `op-${index}`,
        role: 'generic',
        label: [`Operation number ${index} with a descriptive label`],
      }),
    );
    const value = diagram({
      id: 'large',
      title: ['Large'],
      palette: PALETTE,
      main: [main[0], ...main.slice(1)],
    });
    const expected = renderDiagram(value).html;
    const result = await run([fixture('large.json', JSON.parse(JSON.stringify(value)))]);

    expect(expected.length).toBeGreaterThan(64 * 1024);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.length).toBe(expected.length);
    expect(result.stdout).toBe(expected);
  });

  test('authored strings are escaped at the CLI boundary', async () => {
    const file = fixture('hostile.json', JSON.parse(hostileDoc()));
    const result = await run([file]);

    expect(result.code).toBe(0);
    expect(result.stdout).not.toContain('<script>');
    expect(result.stdout).toContain('&lt;script&gt;');
    expect(result.stdout).toContain('&lt;D&amp;&gt;');
    expect(result.stdout).toContain('&#39;');
  });

  test('invalid JSON exits 1 with a readable message', async () => {
    const file = join(workspace, 'broken.json');
    writeFileSync(file, '{"spec": "llm-arch-diagram/1", ');
    const result = await run([file]);

    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('cannot read JSON');
  });

  test('a semantic rejection exits 1 with every diagnostic code and path', async () => {
    const bad = JSON.parse(JSON.stringify(llama3_8b)) as Record<string, unknown>;
    const main = bad.main as unknown[];
    main.push(main[main.length - 1]);

    const result = await run([fixture('duplicate.json', bad)]);

    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('id.duplicate');
    expect(result.stderr).toContain('main[1].id');
  });

  test('a geometry rejection exits 1 with the canvas path', async () => {
    const value = diagram({
      id: 'wide',
      title: ['Wide'],
      palette: PALETTE,
      main: [
        operation({
          id: 'wide-node',
          role: 'generic',
          label: [
            'A label that is far too long to fit inside one main column node, which an author can still get wrong, and longer still so that the natural width crosses the canvas edge entirely',
          ],
        }),
      ],
    });
    const result = await run([fixture('wide.json', JSON.parse(JSON.stringify(value)))]);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('layout.outside-canvas');
    expect(result.stderr).toContain('main[0]');
  });

  test('a missing input file fails without a stack trace', async () => {
    const result = await run([join(workspace, 'absent.json')]);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('cannot read JSON');
    expect(result.stderr).not.toContain('    at ');
  });

  test('an unknown option is a usage error rather than an input filename', async () => {
    const result = await run(['--unknown-option']);

    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('Usage: llm-arch-diagram');
    expect(result.stderr).not.toContain('cannot read JSON');
  });
});
