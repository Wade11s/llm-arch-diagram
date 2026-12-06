import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkDiagram, parseDiagram, renderDiagram, verifyHtml } from '../src/index.ts';
import type { DiagramDoc, Diagnostic, FlowNode } from '../src/index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const SCHEMA = 'llm-arch-diagram.corpus-coverage/1';

interface CensusRow {
  readonly slug: string;
  readonly features: {
    readonly repeat: { readonly present: boolean; readonly counts: readonly number[]; readonly labels: readonly string[]; readonly bracePaths: number };
    readonly residuals: number;
    readonly sideInputs: readonly string[];
    readonly detailBodies: readonly string[];
    readonly moe: { readonly present: boolean; readonly shared: number | null; readonly routed: number | null };
    readonly noteLanes: readonly string[];
    readonly multiply: { readonly total: number };
    readonly plus: { readonly residual: number };
  };
}

interface Census {
  readonly rows: readonly CensusRow[];
  readonly representatives: readonly string[];
  readonly holdout: readonly string[];
}

type GapClass = 'syntax-gap' | 'layout-gap' | 'authoring-ergonomics-gap';

interface CoverageRow {
  readonly slug: string;
  readonly document: string | null;
  readonly verdict: 'clean' | 'diagnostic' | 'missing-document';
  readonly diagnostics: readonly { readonly code: string; readonly path: string; readonly message: string }[];
  readonly findings: readonly { readonly code: string; readonly path: string; readonly message: string }[];
  readonly feature: { readonly matched: readonly string[]; readonly mismatched: readonly string[] };
  readonly gaps: readonly { readonly id: string; readonly class: GapClass; readonly evidence: string }[];
  readonly representative: boolean;
  readonly holdout: boolean;
}

interface DocumentFeature {
  readonly repeat: boolean;
  readonly repeatBrace: boolean;
  readonly repeatLabel: boolean;
  readonly residuals: number;
  readonly sideInputs: number;
  readonly detailBodies: readonly string[];
  readonly moe: boolean;
  readonly moeShared: number | null;
  readonly moeRouted: number | null;
  readonly noteSides: readonly string[];
  readonly multiply: number;
  readonly plus: number;
}

interface Report {
  readonly schema: string;
  readonly census: string;
  readonly documentDir: string;
  readonly count: number;
  readonly clean: number;
  readonly diagnostic: number;
  readonly missing: number;
  readonly rows: readonly CoverageRow[];
  readonly summary: {
    readonly diagnostics: Readonly<Record<string, number>>;
    readonly findings: Readonly<Record<string, number>>;
    readonly gaps: Readonly<Record<string, number>>;
    readonly featureMismatches: Readonly<Record<string, number>>;
  };
}

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : process.argv[index + 1] ?? fallback;
}

interface Visit {
  repeat: boolean;
  repeatBrace: boolean;
  repeatLabel: boolean;
  residuals: number;
  sideInputs: number;
}

function visit(node: FlowNode, out: Visit): void {
  if (node.kind === 'operation') {
    if (node.side !== undefined) out.sideInputs += 1;
    return;
  }
  if (node.kind === 'residual') {
    out.residuals += 1;
    const children = node.children as readonly FlowNode[];
    for (const child of children) visit(child, out);
    return;
  }
  if (node.repeat !== undefined) {
    out.repeat = true;
    out.repeatBrace = out.repeatBrace || node.repeat.brace === true;
    out.repeatLabel = out.repeatLabel || node.repeat.label !== undefined;
  }
  for (const child of node.children) visit(child, out);
}

function documentFeature(doc: DiagramDoc): DocumentFeature {
  const out: Visit = { repeat: false, repeatBrace: false, repeatLabel: false, residuals: 0, sideInputs: 0 };
  for (const node of doc.main) visit(node, out);
  const detailBodies = doc.details.map((detail) => detail.body.kind);
  const moeDetail = doc.details.find((detail) => detail.body.kind === 'moe');
  const moeBody = moeDetail?.body.kind === 'moe' ? moeDetail.body : undefined;
  const noteSides = doc.notes.map((note) => {
    if (note.position === 'left' || note.position === 'above-left' || note.position === 'below-left') return 'left';
    if (note.position === 'right' || note.position === 'above-right' || note.position === 'below-right') return 'right';
    return note.align === 'end' ? 'right' : 'left';
  });
  const multiply = detailBodies.filter((kind) => kind === 'swiglu').length;
  const plus = out.residuals + detailBodies.filter((kind) => kind === 'moe').length;
  const number = (value: string | undefined): number | null => {
    if (value === undefined) return null;
    const parsed = Number(value.replaceAll(',', ''));
    return Number.isFinite(parsed) ? parsed : null;
  };
  return {
    repeat: out.repeat,
    repeatBrace: out.repeatBrace,
    repeatLabel: out.repeatLabel,
    residuals: out.residuals,
    sideInputs: out.sideInputs,
    detailBodies: [...new Set(detailBodies)],
    moe: moeBody !== undefined,
    moeShared: moeBody === undefined ? null : number(moeBody.shared.badge),
    moeRouted: moeBody === undefined ? null : number(moeBody.routed.badge),
    noteSides: [...new Set(noteSides)],
    multiply,
    plus,
  };
}

function compareFeatures(census: CensusRow, doc: DocumentFeature): { matched: string[]; mismatched: string[] } {
  const matched: string[] = [];
  const mismatched: string[] = [];
  const check = (key: string, ok: boolean): void => {
    (ok ? matched : mismatched).push(key);
  };
  check('repeat', census.features.repeat.present === doc.repeat);
  check('repeat.brace', (census.features.repeat.bracePaths > 0) === doc.repeatBrace);
  check('repeat.label', (census.features.repeat.labels.length > 0) === doc.repeatLabel);
  check('residuals', census.features.residuals === doc.residuals);
  check('side-input', (census.features.sideInputs.length > 0) === (doc.sideInputs > 0));
  check('detail-bodies', [...census.features.detailBodies].sort().join('+') === [...doc.detailBodies].sort().join('+'));
  check('moe', census.features.moe.present === doc.moe);
  if (census.features.moe.present && doc.moe) {
    check('moe.shared', census.features.moe.shared === doc.moeShared);
    check('moe.routed', census.features.moe.routed === doc.moeRouted);
  }
  check('notes', (census.features.noteLanes.length > 0) === (doc.noteSides.length > 0));
  check('multiply', census.features.multiply.total === doc.multiply);
  check('plus', census.features.plus.residual === doc.residuals);
  return { matched, mismatched };
}

function gapOf(
  mismatched: readonly string[],
  census: CensusRow,
  doc: DocumentFeature,
): { id: string; class: GapClass; evidence: string }[] {
  const gaps: { id: string; class: GapClass; evidence: string }[] = [];
  for (const key of mismatched) {
    if (key === 'detail-bodies') {
      const unsupported = census.features.detailBodies.filter((body) => body !== 'swiglu' && body !== 'moe');
      const missing = census.features.detailBodies
        .filter((body) => body === 'swiglu' || body === 'moe')
        .filter((body) => !doc.detailBodies.includes(body));
      if (unsupported.length > 0) {
        gaps.push({ id: 'coverage.detail-body-closed', class: 'syntax-gap', evidence: `detail.body cannot name ${unsupported.join(', ')}` });
      }
      if (missing.length > 0) {
        gaps.push({ id: 'coverage.detail-body-dropped', class: 'layout-gap', evidence: `the translator placed no ${missing.join(', ')} body` });
      }
    } else if (key === 'repeat' || key === 'repeat.brace' || key === 'repeat.label') {
      gaps.push({ id: 'coverage.repeat-decoration', class: 'layout-gap', evidence: `derived ${key} differs from the reference` });
    } else if (key === 'residuals' || key === 'plus' || key === 'multiply') {
      gaps.push({ id: 'coverage.flow-grouping', class: 'layout-gap', evidence: `derived ${key} count differs from the reference` });
    } else if (key === 'side-input' || key === 'notes') {
      gaps.push({ id: 'coverage.placement-lane', class: 'layout-gap', evidence: `${key} placement differs from the reference` });
    } else if (key.startsWith('moe.')) gaps.push({ id: 'coverage.moe-arity', class: 'syntax-gap', evidence: key });
    else gaps.push({ id: `coverage.${key}`, class: 'syntax-gap', evidence: key });
  }
  return gaps;
}

function tally(values: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([first], [second]) => first.localeCompare(second)));
}

const censusPath = resolve(PACKAGE, option('--census', 'docs/corpus/census.json'));
const documentDir = resolve(PACKAGE, option('--documents', 'docs/corpus/documents'));
const output = resolve(PACKAGE, option('--output', 'docs/corpus/coverage.json'));
const markdown = resolve(PACKAGE, option('--markdown', 'docs/corpus/coverage.md'));
const strict = process.argv.includes('--strict');
const census = JSON.parse(readFileSync(censusPath, 'utf8')) as Census;
const representatives = new Set(census.representatives);
const holdout = new Set(census.holdout);
const documents = existsSync(documentDir)
  ? new Set(readdirSync(documentDir).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)))
  : new Set<string>();

const rows: CoverageRow[] = [];
for (const row of census.rows) {
  const path = join(documentDir, `${row.slug}.json`);
  if (!documents.has(row.slug) || !existsSync(path)) {
    rows.push({
      slug: row.slug,
      document: null,
      verdict: 'missing-document',
      diagnostics: [],
      findings: [],
      feature: { matched: [], mismatched: [] },
      gaps: [{ id: 'coverage.missing-document', class: 'syntax-gap', evidence: relative(PACKAGE, path) }],
      representative: representatives.has(row.slug),
      holdout: holdout.has(row.slug),
    });
    continue;
  }
  let doc: DiagramDoc | undefined;
  let diagnostics: Diagnostic[] = [];
  let findings: Diagnostic[] = [];
  try {
    doc = parseDiagram(JSON.parse(readFileSync(path, 'utf8')));
    diagnostics = [...checkDiagram(doc)];
    const rendered = renderDiagram(doc);
    findings = [...verifyHtml(rendered.html).diagnostics];
  } catch (error) {
    const carried = (error as { readonly diagnostics?: readonly Diagnostic[] }).diagnostics;
    diagnostics = carried === undefined ? [{ code: 'field.invalid', path: 'document', message: error instanceof Error ? error.message : String(error) }] : [...carried];
  }
  const features = doc === undefined ? undefined : documentFeature(doc);
  const feature = features === undefined
    ? { matched: [], mismatched: [] }
    : compareFeatures(row, features);
  rows.push({
    slug: row.slug,
    document: relative(PACKAGE, path),
    verdict: diagnostics.length === 0 && findings.length === 0 ? 'clean' : 'diagnostic',
    diagnostics: diagnostics.map((diagnostic) => ({ code: diagnostic.code, path: diagnostic.path, message: diagnostic.message })),
    findings: findings.map((finding) => ({ code: finding.code, path: finding.path, message: finding.message })),
    feature,
    gaps: features === undefined ? [] : gapOf(feature.mismatched, row, features),
    representative: representatives.has(row.slug),
    holdout: holdout.has(row.slug),
  });
}

const report: Report = {
  schema: SCHEMA,
  census: relative(PACKAGE, censusPath),
  documentDir: relative(PACKAGE, documentDir),
  count: rows.length,
  clean: rows.filter((row) => row.verdict === 'clean').length,
  diagnostic: rows.filter((row) => row.verdict === 'diagnostic').length,
  missing: rows.filter((row) => row.verdict === 'missing-document').length,
  rows,
  summary: {
    diagnostics: tally(rows.flatMap((row) => row.diagnostics.map((diagnostic) => diagnostic.code))),
    findings: tally(rows.flatMap((row) => row.findings.map((finding) => finding.code))),
    gaps: tally(rows.flatMap((row) => row.gaps.map((gap) => `${gap.class}:${gap.id}`))),
    featureMismatches: tally(rows.flatMap((row) => row.feature.mismatched)),
  },
};
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);

const lines = [
  '# Corpus coverage',
  '',
  `${report.clean} of ${report.count} slugs pass checkDiagram and verifyHtml with no finding. ${report.diagnostic} carry a diagnostic. ${report.missing} have no document yet.`,
  '',
  '| Slug | Verdict | Diagnostics | verifyHtml codes | Feature mismatches | Representative | Holdout |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  ...rows.map((row) => `| ${row.slug} | ${row.verdict} | ${[...new Set(row.diagnostics.map((diagnostic) => diagnostic.code))].join(', ') || '-'} | ${[...new Set(row.findings.map((finding) => finding.code))].join(', ') || '-'} | ${row.feature.mismatched.join(', ') || '-'} | ${row.representative ? 'yes' : ''} | ${row.holdout ? 'yes' : ''} |`),
  '',
  '## Code counts',
  '',
  '| Code | Rows |',
  '| --- | ---: |',
  ...[...Object.entries(report.summary.diagnostics), ...Object.entries(report.summary.findings)].map(([code, count]) => `| ${code} | ${count} |`),
  '',
];
mkdirSync(dirname(markdown), { recursive: true });
writeFileSync(markdown, lines.join('\n'));
console.log(JSON.stringify({ output: relative(PACKAGE, output), markdown: relative(PACKAGE, markdown), clean: report.clean, diagnostic: report.diagnostic, missing: report.missing, summary: report.summary }, null, 2));
if (strict && (report.clean !== report.count || report.rows.some((row) => row.feature.mismatched.length > 0))) process.exit(1);
