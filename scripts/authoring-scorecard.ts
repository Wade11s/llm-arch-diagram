import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { DiagramDoc, Diagnostic, RenderedDiagram } from '../src/index.ts';

const USAGE = 'Usage: bun scripts/authoring-scorecard.ts <run-dir...> [--api <module>] [--summary]';
const RUN_SCHEMA = 'llm-arch-diagram.authoring-run/1';
const DOCUMENT_SPEC = 'llm-arch-diagram/2';
const SCORECARD_SCHEMA = 'llm-arch-diagram.authoring-scorecard/1';
const DEFAULT_API = resolve(import.meta.dir, '..', 'src', 'index.ts');

type Phase = 'author' | 'edit';
type Source = 'document' | 'script';

interface RunManifest {
  readonly schema: string;
  readonly model: string;
  readonly variant: { readonly id: string; readonly source: Source };
  readonly agent: string;
  readonly skill: string;
}

interface AuthoringApi {
  readonly parseDiagram: (input: unknown) => DiagramDoc;
  readonly checkDiagram: (doc: DiagramDoc) => readonly Diagnostic[];
  readonly renderDiagram: (doc: DiagramDoc) => RenderedDiagram;
}

interface Round {
  readonly n: number;
  readonly phase: Phase;
  readonly rel: string;
  readonly json: string;
  readonly log: string | null;
  readonly html: string | null;
  readonly jsonOk: boolean;
  readonly input: unknown;
}

interface Derived {
  readonly diagnostics: readonly Diagnostic[];
  readonly doc: DiagramDoc | null;
}

interface Scorecard {
  readonly schema: string;
  readonly run: RunManifest;
  readonly rounds: {
    readonly recorded: number;
    readonly recordedWithEdit: number;
    readonly toZeroDiagnostics: number | null;
    readonly logMismatches: number | null;
  };
  readonly diagnostics: Record<string, number> | null;
  readonly authoredGeometryNumbers: { readonly total: number; readonly keys: Record<string, number> };
  readonly escapeHatches: {
    readonly attempted: number;
    readonly accepted: number;
    readonly kinds: Record<string, number>;
  };
  readonly deterministic: {
    readonly rerenderIdentical: boolean | null;
    readonly matchesRecordedHtml: boolean | null;
  };
  readonly finalZero: boolean;
  readonly transcript: {
    readonly invocationCount: number;
    readonly withDiagnostics: number;
    readonly failedWithoutDiagnostics: number;
    readonly unknown: number;
    readonly firstCleanInvocation: number | null;
    readonly exampleRuns: number;
  } | null;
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

const SCHEMA_KEYS = new Set([
  'spec', 'id', 'title', 'palette', 'entrance', 'main', 'details', 'notes',
  'kind', 'role', 'label', 'side', 'children', 'tier', 'repeat', 'times', 'brace',
  'anchor', 'tone', 'body', 'input', 'activation', 'gate', 'output',
  'router', 'shared', 'routed', 'badge', 'position', 'align', 'text',
  'bullets', 'em', 'br', 'accent',
]);

const GEOMETRIC_KEYS = new Set([
  'x', 'y', 'width', 'height', 'dx', 'dy', 'left', 'top', 'right', 'bottom',
  'size', 'radius', 'inset', 'pad', 'gap', 'fontSize', 'offset',
]);

const SCRIPT_KEYS = ['x', 'y', 'width', 'height', 'left', 'top'] as const;
const LABEL_GROUP = /(?:^|\.)(?:label|text|title|bullets\[\d+\])(?=(?:\[\d+\]|\.(?:em|br))*$)/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, name: string): string {
  if (typeof value !== 'string') throw new Error(`run.json: ${name} must be a string`);
  return value;
}

function readManifest(runDir: string): RunManifest {
  const path = join(runDir, 'run.json');
  if (!existsSync(path)) throw new Error(`${path} is missing`);
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isRecord(value)) throw new Error('run.json: expected an object');
  if (value.schema !== RUN_SCHEMA) {
    throw new Error(`run.json: schema must be ${RUN_SCHEMA}`);
  }
  if (!isRecord(value.variant)) throw new Error('run.json: variant must be an object');
  const source = value.variant.source;
  if (source !== 'document' && source !== 'script') {
    throw new Error('run.json: variant.source must be "document" or "script"');
  }
  return {
    schema: RUN_SCHEMA,
    model: text(value.model, 'model'),
    variant: { id: text(value.variant.id, 'variant.id'), source },
    agent: text(value.agent, 'agent'),
    skill: text(value.skill, 'skill'),
  };
}

function pad(n: number): string {
  return String(n).padStart(3, '0');
}

function readRounds(runDir: string, phase: Phase): readonly Round[] {
  const dir = join(runDir, 'renders', phase);
  if (!existsSync(dir)) return [];
  const rounds: Round[] = [];
  for (const name of readdirSync(dir)) {
    const match = /^(\d+)\.json$/.exec(name);
    if (match === null) continue;
    const n = Number(match[1]);
    const stem = pad(n);
    const log = join(dir, `${stem}.log`);
    const html = join(dir, `${stem}.html`);
    const json = join(dir, name);
    let input: unknown;
    let jsonOk = false;
    try {
      input = JSON.parse(readFileSync(json, 'utf8'));
      jsonOk = true;
    } catch {
      jsonOk = false;
    }
    rounds.push({
      n,
      phase,
      rel: `${phase}/${stem}`,
      json,
      log: existsSync(log) ? log : null,
      html: existsSync(html) ? html : null,
      jsonOk,
      input,
    });
  }
  return rounds.sort((a, b) => a.n - b.n);
}

function diagnosticsOf(error: unknown): readonly Diagnostic[] | null {
  if (!(error instanceof Error)) return null;
  const candidate = (error as { readonly diagnostics?: unknown }).diagnostics;
  if (!Array.isArray(candidate)) return null;
  const diagnostics: Diagnostic[] = [];
  for (const entry of candidate) {
    if (!isRecord(entry)) return null;
    if (typeof entry.code !== 'string' || typeof entry.path !== 'string' || typeof entry.message !== 'string') {
      return null;
    }
    diagnostics.push({ code: entry.code as Diagnostic['code'], path: entry.path, message: entry.message });
  }
  return diagnostics;
}

function derive(api: AuthoringApi, round: Round): Derived {
  if (!round.jsonOk) return { diagnostics: [], doc: null };
  try {
    const doc = api.parseDiagram(round.input);
    return { diagnostics: api.checkDiagram(doc), doc };
  } catch (error) {
    const diagnostics = diagnosticsOf(error);
    if (diagnostics !== null) return { diagnostics, doc: null };
    throw error;
  }
}

function tally(diagnostics: readonly Diagnostic[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const diagnostic of diagnostics) {
    counts.set(diagnostic.code, (counts.get(diagnostic.code) ?? 0) + 1);
  }
  return Object.fromEntries([...counts.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

function escapeKeys(value: unknown, found: string[], known: ReadonlySet<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) escapeKeys(item, found, known);
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    if (SCHEMA_KEYS.has(key) || known.has(key)) escapeKeys(child, found, known);
    else found.push(key);
  }
}

function allKeys(value: unknown, out: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) allKeys(item, out);
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    out.add(key);
    allKeys(child, out);
  }
}

function droppedKeys(input: unknown, parsed: unknown, out: string[]): void {
  if (Array.isArray(input)) {
    if (Array.isArray(parsed)) input.forEach((item, index) => droppedKeys(item, parsed[index], out));
    else out.push(...Object.keys(input));
    return;
  }
  if (!isRecord(input)) return;
  if (!isRecord(parsed)) {
    out.push(...Object.keys(input));
    return;
  }
  for (const [key, child] of Object.entries(input)) {
    if (!(key in parsed)) {
      out.push(key);
      continue;
    }
    droppedKeys(child, parsed[key], out);
  }
}

function countNumbers(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? 1 : 0;
  if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + countNumbers(item), 0);
  if (isRecord(value)) {
    return Object.values(value).reduce((sum: number, item) => sum + countNumbers(item), 0);
  }
  return 0;
}

function countGeometry(value: unknown): { total: number; keys: Record<string, number> } {
  const counts = new Map<string, number>();
  let total = 0;
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (!isRecord(node)) return;
    for (const [key, child] of Object.entries(node)) {
      if (GEOMETRIC_KEYS.has(key)) {
        const numbers = countNumbers(child);
        if (numbers > 0) {
          counts.set(key, (counts.get(key) ?? 0) + numbers);
          total += numbers;
        }
      } else {
        walk(child);
      }
    }
  };
  walk(value);
  return {
    total,
    keys: Object.fromEntries([...counts.entries()].sort(([a], [b]) => a.localeCompare(b))),
  };
}

function scriptText(runDir: string): string[] {
  if (!existsSync(runDir)) return [];
  return readdirSync(runDir)
    .filter((name) => /\.(mjs|js|ts)$/.test(name) && name !== 'render.mjs')
    .sort()
    .map((name) => readFileSync(join(runDir, name), 'utf8'));
}

function countScriptGeometry(texts: readonly string[]): { total: number; keys: Record<string, number> } {
  const counts = new Map<string, number>();
  let total = 0;
  const pattern = /\b(x|y|width|height|left|top)\s*:\s*-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;
  for (const source of texts) {
    for (const match of source.matchAll(pattern)) {
      const key = (match[1] ?? '').toLowerCase();
      if (!SCRIPT_KEYS.includes(key as (typeof SCRIPT_KEYS)[number])) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      total += 1;
    }
  }
  return {
    total,
    keys: Object.fromEntries([...counts.entries()].sort(([a], [b]) => a.localeCompare(b))),
  };
}

function leaves(value: unknown, path: string, out: Map<string, unknown>): void {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      out.set(path, '[]');
      return;
    }
    value.forEach((item, index) => leaves(item, `${path}[${index}]`, out));
    return;
  }
  if (isRecord(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) {
      out.set(path, '{}');
      return;
    }
    for (const [key, child] of entries) leaves(child, path === '' ? key : `${path}.${key}`, out);
    return;
  }
  out.set(path, value);
}

function diffLeaves(before: unknown, after: unknown): readonly string[] {
  const left = new Map<string, unknown>();
  const right = new Map<string, unknown>();
  leaves(before, '', left);
  leaves(after, '', right);
  const changed: string[] = [];
  for (const [path, value] of left) {
    if (!right.has(path) || !Object.is(right.get(path), value)) changed.push(path);
  }
  for (const path of right.keys()) {
    if (!left.has(path)) changed.push(path);
  }
  return changed.sort();
}

function exitOf(round: Round): number | null {
  if (round.log === null) return null;
  try {
    const value: unknown = JSON.parse(readFileSync(round.log, 'utf8'));
    return isRecord(value) && typeof value.exit === 'number' ? value.exit : null;
  } catch {
    return null;
  }
}

function scriptTextOf(round: Round): string | null {
  return round.jsonOk && isRecord(round.input) && typeof round.input.text === 'string' ? round.input.text : null;
}

function quoted(value: string): string {
  return value.replace(/"[^"\n]*"|'[^'\n]*'|`[^`\n]*`/g, '""');
}

function scriptEdit(before: string, after: string): { changedLines: number; isSingleLabel: boolean } {
  const left = before.split('\n');
  const right = after.split('\n');
  if (left.length !== right.length) return { changedLines: Math.max(left.length, right.length), isSingleLabel: false };
  let changed = 0;
  let labelOnly = true;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index] ?? '';
    const b = right[index] ?? '';
    if (a === b) continue;
    changed += 1;
    if (quoted(a) !== quoted(b)) labelOnly = false;
  }
  return { changedLines: changed, isSingleLabel: changed === 1 && labelOnly };
}

function firstCode(derived: Derived): string | null {
  return derived.diagnostics[0]?.code ?? null;
}

function specOf(round: Round): string | null {
  return isRecord(round.input) && typeof round.input.spec === 'string' ? round.input.spec : null;
}

function logDiagnostics(log: string): readonly Diagnostic[] {
  const value: unknown = JSON.parse(readFileSync(log, 'utf8'));
  if (!isRecord(value) || !Array.isArray(value.diagnostics)) {
    throw new Error(`${log}: diagnostics must be an array`);
  }
  const diagnostics: Diagnostic[] = [];
  for (const entry of value.diagnostics) {
    if (!isRecord(entry)) throw new Error(`${log}: diagnostics entries must be objects`);
    if (typeof entry.code !== 'string' || typeof entry.path !== 'string' || typeof entry.message !== 'string') {
      throw new Error(`${log}: diagnostics entries need code, path, and message`);
    }
    diagnostics.push({ code: entry.code as Diagnostic['code'], path: entry.path, message: entry.message });
  }
  return diagnostics;
}

function sameDiagnostics(a: readonly Diagnostic[], b: readonly Diagnostic[]): boolean {
  const shape = (diagnostics: readonly Diagnostic[]) =>
    diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.path, diagnostic.message]);
  return JSON.stringify(shape(a)) === JSON.stringify(shape(b));
}

async function loadApi(spec: string | null): Promise<AuthoringApi> {
  const path = spec === null ? DEFAULT_API : resolve(process.cwd(), spec);
  const module = (await import(pathToFileURL(path).href)) as Partial<AuthoringApi>;
  for (const name of ['parseDiagram', 'checkDiagram', 'renderDiagram'] as const) {
    if (typeof module[name] !== 'function') throw new Error(`${path} does not export ${name}`);
  }
  return module as AuthoringApi;
}

function score(runDir: string, api: AuthoringApi): Scorecard {
  const run = readManifest(runDir);
  const authorRounds = readRounds(runDir, 'author');
  const editRounds = readRounds(runDir, 'edit');
  const allRounds = [...authorRounds, ...editRounds];
  const unmeasurable: string[] = [];
  const missing = (reason: string): void => {
    if (!unmeasurable.includes(reason)) unmeasurable.push(reason);
  };

  for (const round of allRounds) {
    if (!round.jsonOk) missing(`${round.rel}: submitted document is not readable JSON`);
  }

  const isScript = run.variant.source === 'script';
  const authorDerived = new Map<number, Derived>();
  const editDerived = new Map<number, Derived>();
  if (isScript) {
    missing('diagnostics: source is a script, so the recorder exit status stands in for re-derived diagnostics');
  } else {
    if (authorRounds.length === 0) missing('diagnostics: no author submissions');
    for (const round of authorRounds) {
      if (round.jsonOk) authorDerived.set(round.n, derive(api, round));
    }
    for (const round of editRounds) {
      if (round.jsonOk) editDerived.set(round.n, derive(api, round));
    }
  }

  let toZeroDiagnostics: number | null = null;
  if (isScript) {
    const clean = authorRounds.find((round) => exitOf(round) === 0);
    toZeroDiagnostics = clean === undefined ? null : clean.n;
  } else if (authorRounds.length === 0) {
    missing('rounds.toZeroDiagnostics: no author submissions');
  } else {
    for (const round of authorRounds) {
      const derived = authorDerived.get(round.n);
      if (derived !== undefined && derived.diagnostics.length === 0) {
        toZeroDiagnostics = round.n;
        break;
      }
    }
  }

  let logMismatches = 0;
  if (isScript) {
    missing('rounds.logMismatches: source is a script');
  } else {
    for (const round of allRounds) {
      if (round.log === null) {
        missing(`rounds: ${round.rel} has no render log`);
        continue;
      }
      const derived = round.phase === 'author' ? authorDerived.get(round.n) : editDerived.get(round.n);
      if (derived === undefined) continue;
      try {
        if (!sameDiagnostics(logDiagnostics(round.log), derived.diagnostics)) logMismatches += 1;
      } catch (error) {
        logMismatches += 1;
        missing(`rounds: ${round.rel} log does not parse (${error instanceof Error ? error.message : String(error)})`);
      }
    }
  }

  const lastAuthor = authorRounds.at(-1);
  const lastEdit = editRounds.at(-1);
  const lastAuthorDerived = lastAuthor === undefined ? undefined : authorDerived.get(lastAuthor.n);
  const lastEditDerived = lastEdit === undefined ? undefined : editDerived.get(lastEdit.n);

  const diagnostics = isScript
    ? null
    : tally(authorRounds.flatMap((round) => [...(authorDerived.get(round.n)?.diagnostics ?? [])]));

  let geometry = { total: 0, keys: {} as Record<string, number> };
  if (isScript) {
    const recorded = lastAuthor !== undefined && lastAuthor.jsonOk && isRecord(lastAuthor.input)
      && lastAuthor.input.source === 'script' && typeof lastAuthor.input.text === 'string';
    const texts = recorded ? [String(lastAuthor.input.text)] : scriptText(runDir);
    if (texts.length === 0) {
      missing('authoredGeometryNumbers: source is a script and no script text was recorded');
    } else {
      geometry = countScriptGeometry(texts);
    }
  } else if (lastAuthor === undefined) {
    missing('authoredGeometryNumbers: no author submission');
  } else if (!lastAuthor.jsonOk) {
    missing(`authoredGeometryNumbers: ${lastAuthor.rel} is not readable JSON`);
  } else if (lastAuthorDerived === undefined || lastAuthorDerived.doc === null) {
    missing(`authoredGeometryNumbers: ${lastAuthor.rel} does not parse, so a zero would read as measured`);
  } else {
    geometry = countGeometry(lastAuthor.input);
  }

  let attempted = 0;
  let accepted = 0;
  const kinds = new Map<string, number>();
  const keptKeys = new Set<string>();
  for (const derived of [...authorDerived.values(), ...editDerived.values()]) {
    if (derived.doc !== null) allKeys(derived.doc, keptKeys);
  }
  if (authorRounds.length === 0 && !isScript) missing('escapeHatches: no author submissions');
  if (isScript) missing('escapeHatches: source is a script, so the counter has no document to read');
  for (const round of isScript ? [] : allRounds) {
    if (!round.jsonOk) continue;
    const spec = specOf(round);
    if (spec !== DOCUMENT_SPEC) {
      missing(`escapeHatches: ${round.rel} is ${spec === null ? 'a document without a spec' : `spec ${spec}`}`);
      continue;
    }
    const derived = round.phase === 'author' ? authorDerived.get(round.n) : editDerived.get(round.n);
    const found: string[] = [];
    if (derived !== undefined && derived.doc !== null) droppedKeys(round.input, derived.doc, found);
    else escapeKeys(round.input, found, keptKeys);
    if (found.length === 0) continue;
    for (const key of found) kinds.set(key, (kinds.get(key) ?? 0) + 1);
    if (derived !== undefined && derived.doc !== null) accepted += found.length;
    else attempted += found.length;
  }

  const deterministic: { rerenderIdentical: boolean | null; matchesRecordedHtml: boolean | null } = {
    rerenderIdentical: null,
    matchesRecordedHtml: null,
  };
  let finalZero = false;
  if (isScript) {
    missing('deterministic: source is a script');
    if (lastAuthor === undefined) missing('finalZero: no author submission');
    else finalZero = exitOf(lastAuthor) === 0;
  } else if (lastAuthor === undefined) {
    missing('deterministic: no author submission');
    missing('finalZero: no author submission');
  } else if (!lastAuthor.jsonOk) {
    missing(`deterministic: ${lastAuthor.rel} is not readable JSON`);
    missing(`finalZero: ${lastAuthor.rel} is not readable JSON`);
  } else if (lastAuthorDerived === undefined || lastAuthorDerived.doc === null) {
    const code = lastAuthorDerived === undefined ? null : firstCode(lastAuthorDerived);
    const spec = specOf(lastAuthor);
    missing(spec === null
      ? `deterministic: ${lastAuthor.rel} does not parse (${code ?? 'unknown'})`
      : `deterministic: ${lastAuthor.rel} is spec ${spec}`);
    missing(`finalZero: ${lastAuthor.rel} does not parse`);
  } else {
    finalZero = lastAuthorDerived.diagnostics.length === 0;
    try {
      const first = api.renderDiagram(lastAuthorDerived.doc).html;
      const second = api.renderDiagram(lastAuthorDerived.doc).html;
      const identical = first === second;
      deterministic.rerenderIdentical = identical;
      deterministic.matchesRecordedHtml = lastAuthor.html === null
        ? null
        : first === readFileSync(lastAuthor.html, 'utf8');
      if (lastAuthor.html === null) missing('deterministic.matchesRecordedHtml: no recorded HTML');
    } catch (error) {
      missing(`deterministic: ${lastAuthor.rel} does not render (${error instanceof Error ? error.message : String(error)})`);
    }
  }

  const edit: {
    present: boolean;
    rounds: number;
    changedLeaves: number;
    changedPaths: readonly string[];
    changedLabels: readonly string[];
    isSingleLabel: boolean;
    zeroAfter: boolean;
    survived: boolean | null;
    lastZero: boolean | null;
    diagnostics: Record<string, number>;
  } = {
    present: lastAuthor !== undefined && lastEdit !== undefined,
    rounds: editRounds.length,
    changedLeaves: 0,
    changedPaths: [],
    changedLabels: [],
    isSingleLabel: false,
    zeroAfter: false,
    survived: null,
    lastZero: null,
    diagnostics: {},
  };
  const firstEdit = editRounds[0];
  const firstEditDerived = firstEdit === undefined ? undefined : editDerived.get(firstEdit.n);
  if (lastAuthor === undefined || firstEdit === undefined) {
    missing('edit: no edit phase');
  } else if (isScript) {
    const before = scriptTextOf(lastAuthor);
    const after = scriptTextOf(firstEdit);
    if (before === null || after === null) {
      missing('edit: a submitted script was not recorded as text');
    } else {
      const verdict = scriptEdit(before, after);
      const zeroAfter = exitOf(firstEdit) === 0;
      edit.changedLeaves = verdict.changedLines;
      edit.isSingleLabel = verdict.isSingleLabel;
      edit.zeroAfter = zeroAfter;
      edit.survived = verdict.isSingleLabel && zeroAfter;
      edit.lastZero = lastEdit === undefined ? null : exitOf(lastEdit) === 0;
    }
  } else if (!lastAuthor.jsonOk || !firstEdit.jsonOk) {
    missing('edit: a submitted document is not readable JSON');
  } else {
    const paths = diffLeaves(lastAuthor.input, firstEdit.input);
    const groups = new Set(paths.map(labelGroup));
    const changed = paths.length > 0 && groups.size === 1 && !groups.has(null);
    const editDiagnostics = firstEditDerived?.diagnostics ?? [];
    const zeroAfter = firstEditDerived !== undefined && firstEditDerived.doc !== null && editDiagnostics.length === 0;
    edit.changedLeaves = paths.length;
    edit.changedPaths = paths;
    edit.changedLabels = [...groups].filter((group): group is string => group !== null).sort();
    edit.isSingleLabel = changed;
    edit.zeroAfter = zeroAfter;
    edit.survived = changed && zeroAfter;
    edit.lastZero = lastEditDerived !== undefined && lastEditDerived.doc !== null && lastEditDerived.diagnostics.length === 0;
    edit.diagnostics = tally(editDiagnostics);
  }

  const transcriptPath = join(runDir, 'transcript.json');
  const transcriptRaw: unknown = existsSync(transcriptPath) ? JSON.parse(readFileSync(transcriptPath, 'utf8')) : null;
  const transcript = isRecord(transcriptRaw)
    && typeof transcriptRaw.invocationCount === 'number'
    && typeof transcriptRaw.withDiagnostics === 'number'
    ? {
        invocationCount: transcriptRaw.invocationCount,
        withDiagnostics: transcriptRaw.withDiagnostics,
        failedWithoutDiagnostics: typeof transcriptRaw.failedWithoutDiagnostics === 'number' ? transcriptRaw.failedWithoutDiagnostics : 0,
        unknown: typeof transcriptRaw.unknown === 'number' ? transcriptRaw.unknown : 0,
        firstCleanInvocation: typeof transcriptRaw.firstCleanInvocation === 'number' ? transcriptRaw.firstCleanInvocation : null,
        exampleRuns: typeof transcriptRaw.exampleRuns === 'number' ? transcriptRaw.exampleRuns : 0,
      }
    : null;

  return {
    schema: SCORECARD_SCHEMA,
    run,
    rounds: {
      recorded: authorRounds.length,
      recordedWithEdit: allRounds.length,
      toZeroDiagnostics,
      logMismatches: isScript ? null : logMismatches,
    },
    transcript,
    diagnostics,
    authoredGeometryNumbers: geometry,
    escapeHatches: {
      attempted,
      accepted,
      kinds: Object.fromEntries([...kinds.entries()].sort(([a], [b]) => a.localeCompare(b))),
    },
    deterministic,
    finalZero,
    edit,
    unmeasurable,
  };
}

function labelGroup(path: string): string | null {
  const match = LABEL_GROUP.exec(path);
  return match === null ? null : path.slice(0, match.index + match[0].length);
}

function diagnosticsTotal(scorecard: Scorecard): number | null {
  if (scorecard.diagnostics === null) return null;
  return Object.values(scorecard.diagnostics).reduce((sum, count) => sum + count, 0);
}

function summaryLine(runDir: string, scorecard: Scorecard): string {
  const { run, rounds, deterministic, edit } = scorecard;
  return [
    basename(runDir),
    `model=${run.model}`,
    `variant=${run.variant.id}`,
    `toZero=${rounds.toZeroDiagnostics ?? '-'}`,
    `inferred.toZero=${scorecard.transcript?.firstCleanInvocation ?? '-'}`,
    `invocations=${scorecard.transcript?.invocationCount ?? '-'}`,
    `failed=${scorecard.transcript?.failedWithoutDiagnostics ?? '-'}`,
    `unknown=${scorecard.transcript?.unknown ?? '-'}`,
    `diagnostics=${diagnosticsTotal(scorecard) ?? '-'}`,
    `geometry=${scorecard.authoredGeometryNumbers.total}`,
    `escapes=${scorecard.unmeasurable.some((entry) => entry.startsWith('escapeHatches'))
      ? '-'
      : String(scorecard.escapeHatches.attempted + scorecard.escapeHatches.accepted)}`,
    `deterministic=${deterministic.rerenderIdentical ?? '-'}`,
    `edit.rounds=${edit.rounds}`,
    `edit.survived=${edit.survived ?? '-'}`,
    `edit.lastZero=${edit.lastZero ?? '-'}`,
  ].join(' ');
}

function summaryTable(rows: readonly { runDir: string; scorecard: Scorecard }[]): string {
  const header = ['model', 'variant', 'toZero', 'inferred.toZero', 'diagnostics', 'geometry', 'escapes', 'deterministic', 'edit.survived'];
  const lines = rows.map(({ scorecard }) => [
    scorecard.run.model,
    scorecard.run.variant.id,
    String(scorecard.rounds.toZeroDiagnostics ?? '-'),
    String(scorecard.transcript?.firstCleanInvocation ?? '-'),
    String(diagnosticsTotal(scorecard) ?? '-'),
    String(scorecard.authoredGeometryNumbers.total),
    scorecard.unmeasurable.some((entry) => entry.startsWith('escapeHatches'))
      ? '-'
      : String(scorecard.escapeHatches.attempted + scorecard.escapeHatches.accepted),
    String(scorecard.deterministic.rerenderIdentical ?? '-'),
    String(scorecard.edit.survived ?? '-'),
  ]);
  return [header, ...lines].map((row) => `| ${row.join(' | ')} |`).join('\n');
}

interface Options {
  readonly runDirs: readonly string[];
  readonly api: string | null;
  readonly summary: boolean;
}

function options(argv: readonly string[]): Options {
  const runDirs: string[] = [];
  let api: string | null = null;
  let summary = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? '';
    if (argument === '--summary') summary = true;
    else if (argument === '--api') {
      const value = argv[index + 1];
      if (value === undefined) throw new Error('--api needs a module path');
      api = value;
      index += 1;
    } else if (argument.startsWith('-')) throw new Error(`unknown option ${argument}`);
    else runDirs.push(argument);
  }
  if (runDirs.length === 0) throw new Error(USAGE);
  return { runDirs, api, summary };
}

async function main(argv: readonly string[]): Promise<number> {
  let parsed: Options;
  try {
    parsed = options(argv);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n${USAGE}\n`);
    return 2;
  }

  let api: AuthoringApi;
  try {
    api = await loadApi(parsed.api);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }

  const rows: { runDir: string; scorecard: Scorecard }[] = [];
  for (const runDir of parsed.runDirs) {
    const scorecard = score(runDir, api);
    writeFileSync(join(runDir, 'scorecard.json'), `${JSON.stringify(scorecard, null, 2)}\n`);
    rows.push({ runDir, scorecard });
    if (parsed.summary) process.stdout.write(`${summaryLine(runDir, scorecard)}\n`);
    else process.stdout.write(`wrote ${join(runDir, 'scorecard.json')}\n`);
  }
  if (parsed.summary && rows.length > 1) process.stdout.write(`\n${summaryTable(rows)}\n`);
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  },
);
