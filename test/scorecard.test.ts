import { afterAll, describe, expect, test } from 'bun:test';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RECORDER = join(ROOT, 'scripts', 'authoring-recorder.mjs');
const SCORECARD = join(ROOT, 'scripts', 'authoring-scorecard.ts');
const CLI = join(ROOT, 'cli', 'render.ts');
const workspace = mkdtempSync(join(tmpdir(), 'atlas-scorecard-'));

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

interface Scorecard {
  readonly schema: string;
  readonly rounds: {
    readonly recorded: number;
    readonly recordedWithEdit: number;
    readonly toZeroDiagnostics: number | null;
    readonly logMismatches: number | null;
  };
  readonly diagnostics: Record<string, number> | null;
  readonly authoredGeometryNumbers: { readonly total: number; readonly keys: Record<string, number> };
  readonly escapeHatches: { readonly attempted: number; readonly accepted: number; readonly kinds: Record<string, number> };
  readonly deterministic: { readonly rerenderIdentical: boolean | null; readonly matchesRecordedHtml: boolean | null };
  readonly finalZero: boolean;
  readonly edit: {
    readonly present: boolean;
    readonly rounds: number;
    readonly changedLeaves: number;
    readonly changedPaths: readonly string[];
    readonly changedLabels: readonly string[];
    readonly isSingleLabel: boolean;
    readonly zeroAfter: boolean;
    readonly survived: boolean | null;
    readonly lastZero: boolean | null;
    readonly diagnostics: Record<string, number>;
  };
  readonly unmeasurable: readonly string[];
}

function document(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    spec: 'llm-arch-diagram/2',
    id: 'tiny',
    title: ['Tiny'],
    palette: { title: '#0076ba', accent: '#0076ba', repeat: '#929292' },
    main: [{ kind: 'operation', id: 'out', role: 'io', label: ['Output'] }],
    details: [],
    notes: [],
    ...overrides,
  };
}

function detailedDocument(title: string): Record<string, unknown> {
  return document({
    details: [{
      kind: 'detail',
      id: 'detail',
      anchor: 'out',
      tone: 'accent',
      title: [title],
      body: {
        kind: 'swiglu',
        id: 'body',
        input: { id: 'body-in', label: ['In'] },
        activation: { id: 'body-activation', label: ['Activation'] },
        gate: { id: 'body-gate', label: ['Gate'] },
        output: { id: 'body-out', label: ['Out'] },
      },
    }],
  });
}

function runDir(name: string, source: 'document' | 'script' = 'document'): string {
  const dir = join(workspace, name);
  mkdirSync(dir, { recursive: true });
  copyFileSync(RECORDER, join(dir, 'render.mjs'));
  const bin = join(dir, 'bin');
  mkdirSync(bin, { recursive: true });
  const cli = join(bin, 'llm-arch-diagram');
  writeFileSync(cli, `#!/bin/sh\nexec bun "${CLI}" "$@"\n`);
  chmodSync(cli, 0o755);
  writeFileSync(join(dir, 'run.json'), JSON.stringify({
    schema: 'llm-arch-diagram.authoring-run/1',
    model: 'tiny-model',
    variant: { id: 'document', source },
    agent: 'test-agent',
    skill: 'draw-llm-architecture',
  }));
  return dir;
}

function record(dir: string, value: unknown, phase: 'author' | 'edit' = 'author'): { code: number; stdout: string; stderr: string } {
  writeFileSync(join(dir, 'doc.json'), JSON.stringify(value));
  writeFileSync(join(dir, '.phase'), phase);
  const result = Bun.spawnSync({
    cmd: ['node', join(dir, 'render.mjs'), 'doc.json', 'out.html'],
    cwd: dir,
    env: { ...process.env, LLM_ARCH_CLI: join(dir, 'bin', 'llm-arch-diagram') },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return {
    code: result.exitCode ?? 1,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

function score(dir: string): Scorecard {
  const result = Bun.spawnSync({
    cmd: ['bun', SCORECARD, dir],
    cwd: ROOT,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return JSON.parse(readFileSync(join(dir, 'scorecard.json'), 'utf8')) as Scorecard;
}

function log(dir: string, phase: string, n: number): Record<string, unknown> {
  return JSON.parse(readFileSync(join(dir, 'renders', phase, `${String(n).padStart(3, '0')}.log`), 'utf8')) as Record<string, unknown>;
}

describe('authoring scorecard', () => {
  test('records each phase, re-derives diagnostics, and finds the first clean round', () => {
    const dir = runDir('rounds');
    const broken = record(dir, document({
      notes: [{ kind: 'note', id: 'note', anchor: 'missing', position: 'below', text: ['Hello'] }],
    }));
    expect(broken.code).toBe(1);
    expect(broken.stderr).toContain('llm-arch-diagram: anchor.unknown at notes[0].anchor:');
    expect(existsSync(join(dir, 'renders', 'author', '001.json'))).toBe(true);
    expect(existsSync(join(dir, 'renders', 'author', '001.html'))).toBe(false);
    const failure = log(dir, 'author', 1);
    expect(failure.n).toBe(1);
    expect(failure.phase).toBe('author');
    expect(failure.exit).toBe(1);
    expect(failure.args).toEqual(['doc.json', 'out.html']);
    expect(failure.diagnostics).toEqual([
      expect.objectContaining({ code: 'anchor.unknown', path: 'notes[0].anchor' }),
    ]);

    const clean = record(dir, document());
    expect(clean.code).toBe(0);
    expect(existsSync(join(dir, 'renders', 'author', '002.html'))).toBe(true);
    expect(log(dir, 'author', 2).diagnostics).toEqual([]);

    const card = score(dir);
    expect(card.schema).toBe('llm-arch-diagram.authoring-scorecard/1');
    expect(card.rounds.recorded).toBe(2);
    expect(card.rounds.toZeroDiagnostics).toBe(2);
    expect(card.rounds.logMismatches).toBe(0);
    expect(card.diagnostics).toEqual({ 'anchor.unknown': 1 });
    expect(card.finalZero).toBe(true);
  });

  test('counts a style key as an escape hatch the schema does not define', () => {
    const dir = runDir('escape');
    expect(record(dir, document({ style: 'bold' })).code).toBe(0);
    const card = score(dir);
    expect(card.escapeHatches).toEqual({ attempted: 0, accepted: 1, kinds: { style: 1 } });
  });

  test('counts geometric numeric leaves and reports zero for a semantic document', () => {
    const semantic = runDir('geometry-semantic');
    record(semantic, document());
    expect(score(semantic).authoredGeometryNumbers).toEqual({ total: 0, keys: {} });

    const geometric = runDir('geometry-explicit');
    record(geometric, document({ x: 0, y: 0, width: 100, height: 50 }));
    expect(score(geometric).authoredGeometryNumbers).toEqual({
      total: 4,
      keys: { height: 1, width: 1, x: 1, y: 1 },
    });
  });

  test('renders the last author document twice and compares the recorded HTML', () => {
    const dir = runDir('deterministic');
    record(dir, document());
    expect(score(dir).deterministic).toEqual({ rerenderIdentical: true, matchesRecordedHtml: true });
  });

  test('a single-label edit that overflows does not survive', () => {
    const dir = runDir('edit');
    record(dir, detailedDocument('MoE layer'));
    const edited = detailedDocument('MoE layer with a label long enough to overflow the detail title box');
    expect(record(dir, edited, 'edit').code).toBe(1);

    const card = score(dir);
    expect(card.edit.present).toBe(true);
    expect(card.edit.changedLeaves).toBe(1);
    expect(card.edit.changedPaths).toEqual(['details[0].title[0]']);
    expect(card.edit.changedLabels).toEqual(['details[0].title']);
    expect(card.edit.isSingleLabel).toBe(true);
    expect(card.edit.zeroAfter).toBe(false);
    expect(card.edit.survived).toBe(false);
    expect(card.edit.diagnostics).toEqual({ 'text.overflow': 1 });
  });

  test('a replaced label array is one label and two changed labels are not a single edit', () => {
    const dir = runDir('labels');
    const base = detailedDocument('MoE layer');
    record(dir, base);
    const one = detailedDocument('MoE layer');
    one.main = [{ kind: 'operation', id: 'out', role: 'io', label: ['Output', 'projection', 'layer'] }];
    record(dir, one, 'edit');
    const card = score(dir);
    expect(card.edit.changedLeaves).toBe(2);
    expect(card.edit.changedLabels).toEqual(['main[0].label']);
    expect(card.edit.isSingleLabel).toBe(true);
    const dir2 = runDir('labels-two');
    record(dir2, detailedDocument('MoE layer'));
    const two = detailedDocument('MoE layer');
    two.main = [{ kind: 'operation', id: 'out', role: 'io', label: ['Output', 'projection', 'layer'] }];
    two.details = [{
      kind: 'detail', id: 'detail', anchor: 'out', tone: 'accent', title: ['MoE', 'layer'],
      body: {
        kind: 'swiglu',
        id: 'body',
        input: { id: 'body-in', label: ['In'] },
        activation: { id: 'body-activation', label: ['Activation'] },
        gate: { id: 'body-gate', label: ['Gate'] },
        output: { id: 'body-out', label: ['Out'] },
      },
    }];
    record(dir2, two, 'edit');
    const both = score(dir2);
    expect(both.edit.changedLabels).toEqual(['details[0].title', 'main[0].label']);
    expect(both.edit.isSingleLabel).toBe(false);
  });

  test('a script variant cannot re-derive diagnostics and counts script geometry', () => {
    const dir = runDir('script', 'script');
    writeFileSync(join(dir, 'author.mjs'), 'const box = { x: 0, y: 0, width: 200, height: 100 };\nexport { box };\n');
    const card = score(dir);
    expect(card.diagnostics).toBeNull();
    expect(card.rounds.logMismatches).toBeNull();
    expect(card.unmeasurable.some((reason) =>
      reason.startsWith('diagnostics:') && reason.includes('source is a script'))).toBe(true);
    expect(card.authoredGeometryNumbers).toEqual({
      total: 4,
      keys: { height: 1, width: 1, x: 1, y: 1 },
    });
  });

  test('the edit verdict reads the first edit render, and a repair in a later render does not count as surviving', () => {
    const dir = runDir('edit-first');
    record(dir, detailedDocument('MoE layer'));
    const long = detailedDocument('MoE layer with a label long enough to overflow the detail title box');
    expect(record(dir, long, 'edit').code).toBe(1);
    expect(record(dir, detailedDocument('MoE layer'), 'edit').code).toBe(0);

    const card = score(dir);
    expect(card.edit.rounds).toBe(2);
    expect(card.edit.isSingleLabel).toBe(true);
    expect(card.edit.survived).toBe(false);
    expect(card.edit.lastZero).toBe(true);
  });

  test('a script run counts rounds and a one-line label edit from the recorder exit status', () => {
    const dir = runDir('script-edit', 'script');
    const script = (label: string, width: number): string =>
      `place(baseBox(label: "${label}"), { x: 10, y: 20, width: ${width}, height: 60 }, "a")\nrenderPlaced(placed);\n`;
    const write = (phase: 'author' | 'edit', n: number, text: string, exit: number): void => {
      mkdirSync(join(dir, 'renders', phase), { recursive: true });
      const stem = String(n).padStart(3, '0');
      writeFileSync(join(dir, 'renders', phase, `${stem}.json`), JSON.stringify({ source: 'script', file: 'build.mjs', text }));
      writeFileSync(join(dir, 'renders', phase, `${stem}.log`), JSON.stringify({ n, phase, at: 't', exit, ms: 1, args: [], stdout: '', stderr: '', diagnostics: [] }));
      if (exit === 0) writeFileSync(join(dir, 'renders', phase, `${stem}.html`), '<!doctype html>');
    };
    write('author', 1, script('Attention', 400), 1);
    write('author', 2, script('Attention', 300), 0);
    write('edit', 1, script('Grouped-query self-attention', 300), 0);

    const card = score(dir);
    expect(card.rounds.recorded).toBe(card.rounds.recordedWithEdit - card.edit.rounds);
    expect(card.rounds.toZeroDiagnostics).toBe(2);
    expect(card.finalZero).toBe(true);
    expect(card.edit.isSingleLabel).toBe(true);
    expect(card.edit.survived).toBe(true);
    expect(card.deterministic.rerenderIdentical).toBeNull();
  });

  test('a spec atlas-diagram/1 document reports spec.unsupported', () => {
    const dir = runDir('atlas');
    expect(record(dir, {
      spec: 'atlas-diagram/1',
      id: 'mistral-7b',
      title: ['Mistral 7B'],
      accent: 'orange',
      main: [{ kind: 'operation', id: 'out', role: 'io', label: ['Output'] }],
    }).code).toBe(1);

    const card = score(dir);
    expect(card.diagnostics).toEqual({ 'spec.unsupported': 1 });
    expect(card.finalZero).toBe(false);
    expect(card.unmeasurable.join('\n')).toContain('spec atlas-diagram/1');
    expect(card.escapeHatches).toEqual({ attempted: 0, accepted: 0, kinds: {} });
    expect(card.unmeasurable.join('\n')).toContain('escapeHatches: author/001 is spec atlas-diagram/1');
    expect(card.unmeasurable.join('\n')).toContain('authoredGeometryNumbers: author/001 does not parse');
    expect(card.authoredGeometryNumbers.total).toBe(0);
  });
});
