// Scores the 132 submitted documents against the scene oracle.
//
// Usage:
//   bun scripts/corpus-fidelity.ts                    # docs/corpus/fidelity.json
//   bun scripts/corpus-fidelity.ts --samples a,b
//   bun scripts/corpus-fidelity.ts --record llama-3-8b # dump both feature records
//
// The scene is the reference. The document is the candidate. Every family is a
// multiset of items per slug, so precision and recall count items, not rows.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkDiagram, layoutDiagram, parseDiagram, renderDiagram, verifyHtml } from '../src/index.ts';
import type { DiagramDoc } from '../src/index.ts';
import {
  FEATURE_FAMILIES,
  aggregate,
  documentFeatures,
  sceneFeatures,
  scorePair,
  type FamilyScore,
  type FeatureFamily,
  type FeatureRecord,
} from './corpus-features.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const SCHEMA = 'llm-arch-diagram.corpus-fidelity/1';
const DEFAULT_SCENE = join(PACKAGE, 'docs', 'corpus', 'scene');
const DEFAULT_DOCUMENTS = join(PACKAGE, 'docs', 'corpus', 'documents');
const DEFAULT_OUTPUT = join(PACKAGE, 'docs', 'corpus', 'fidelity.json');
const DEFAULT_MARKDOWN = join(PACKAGE, 'docs', 'corpus', 'fidelity.md');

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : process.argv[index + 1] ?? fallback;
}

export interface FidelityRow {
  readonly slug: string;
  readonly document: string;
  readonly diagnostics: number;
  readonly diagnosticsByCode: Readonly<Record<string, number>>;
  readonly findings: number;
  readonly findingsByCode: Readonly<Record<string, number>>;
  readonly families: readonly FamilyScore[];
  readonly exactFamilies: readonly FeatureFamily[];
  readonly featureF1: number;
  readonly reference: FeatureRecord;
  readonly candidate: FeatureRecord;
}

interface Report {
  readonly schema: string;
  readonly scene: string;
  readonly documents: string;
  readonly count: number;
  readonly clean: number;
  readonly withDiagnostics: number;
  readonly withFindings: number;
  readonly families: ReturnType<typeof aggregate>;
  readonly distributions: Readonly<Record<FeatureFamily, { min: number; p25: number; median: number; p75: number; max: number }>>;
  readonly meanFeatureF1: number;
  readonly exactRows: number;
  readonly rows: readonly FidelityRow[];
}

function increment(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

function loadDocuments(directory: string): Map<string, DiagramDoc> {
  const documents = new Map<string, DiagramDoc>();
  if (!existsSync(directory)) return documents;
  for (const name of readdirSync(directory).filter((entry) => entry.endsWith('.json')).sort()) {
    const slug = name.slice(0, -'.json'.length);
    try {
      documents.set(slug, parseDiagram(JSON.parse(readFileSync(join(directory, name), 'utf8'))));
    } catch {
      // A rejected document is reported as missing by the corpus coverage gate.
    }
  }
  return documents;
}

const sceneDir = resolve(PACKAGE, option('--scene', DEFAULT_SCENE));
const documentDir = resolve(PACKAGE, option('--documents', DEFAULT_DOCUMENTS));
const output = resolve(PACKAGE, option('--output', DEFAULT_OUTPUT));
const markdown = resolve(PACKAGE, option('--markdown', DEFAULT_MARKDOWN));
const selected = option('--samples', '').split(',').filter(Boolean);
const recordSlug = option('--record', '');
const documents = loadDocuments(documentDir);
const slugs = readdirSync(sceneDir)
  .filter((name) => name.endsWith('.json') && name !== 'index.json')
  .map((name) => name.slice(0, -'.json'.length))
  .filter((slug) => selected.length === 0 || selected.includes(slug))
  .sort();
if (slugs.length === 0) throw new Error('no scene rows selected');

if (recordSlug !== '') {
  const scene = JSON.parse(readFileSync(join(sceneDir, `${recordSlug}.json`), 'utf8'));
  const reference = sceneFeatures(scene);
  const doc = documents.get(recordSlug);
  const candidate = doc === undefined ? undefined : documentFeatures(doc, layoutDiagram(doc));
  console.log(JSON.stringify({ slug: recordSlug, reference, candidate }, null, 2));
  process.exit(0);
}

const rows: FidelityRow[] = [];
for (const slug of slugs) {
  const scene = JSON.parse(readFileSync(join(sceneDir, `${slug}.json`), 'utf8'));
  const reference = sceneFeatures(scene);
  const doc = documents.get(slug);
  if (doc === undefined) {
    rows.push({
      slug,
      document: 'missing',
      diagnostics: 0,
      diagnosticsByCode: {},
      findings: 0,
      findingsByCode: {},
      families: scorePair(reference, {
        panels: [],
        repeat: { counts: [], braces: 0 },
        residuals: 0,
        sides: { count: 0, labels: [] },
        bodies: [],
        moe: [],
        notes: [],
        crossRow: 0,
        operators: [],
      }),
      exactFamilies: [],
      featureF1: 0,
      reference,
      candidate: {
        panels: [],
        repeat: { counts: [], braces: 0 },
        residuals: 0,
        sides: { count: 0, labels: [] },
        bodies: [],
        moe: [],
        notes: [],
        crossRow: 0,
        operators: [],
      },
    });
    continue;
  }
  const diagnostics = checkDiagram(doc);
  const placed = layoutDiagram(doc);
  const candidate = documentFeatures(doc, placed);
  const families = scorePair(reference, candidate);
  const diagnosticsByCode: Record<string, number> = {};
  for (const diagnostic of diagnostics) increment(diagnosticsByCode, diagnostic.code);
  let findings: readonly { code: string }[] = [];
  const findingsByCode: Record<string, number> = {};
  if (diagnostics.length === 0) {
    const html = renderDiagram(doc).html;
    findings = verifyHtml(html).diagnostics;
    for (const finding of findings) increment(findingsByCode, finding.code);
  }
  const exactFamilies = families.filter((family) => family.exact === 1).map((family) => family.family);
  rows.push({
    slug,
    document: 'present',
    diagnostics: diagnostics.length,
    diagnosticsByCode,
    findings: findings.length,
    findingsByCode,
    families,
    exactFamilies,
    featureF1: families.reduce((sum, family) => sum + family.f1, 0) / families.length,
    reference,
    candidate,
  });
}

const families = aggregate(rows.map((row) => row.families));
const quantile = (sorted: readonly number[], fraction: number): number => {
  if (sorted.length === 0) return 0;
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const first = sorted[lower] ?? 0;
  const second = sorted[upper] ?? first;
  return first + (second - first) * (position - lower);
};
const distributions = Object.fromEntries(
  FEATURE_FAMILIES.map((family) => {
    const values = rows.map((row) => row.families.find((entry) => entry.family === family)?.f1 ?? 0).sort((first, second) => first - second);
    return [family, {
      min: values[0] ?? 0,
      p25: quantile(values, 0.25),
      median: quantile(values, 0.5),
      p75: quantile(values, 0.75),
      max: values.at(-1) ?? 0,
    }];
  }),
) as Report['distributions'];
const report: Report = {
  schema: SCHEMA,
  scene: 'docs/corpus/scene',
  documents: 'docs/corpus/documents',
  count: rows.length,
  clean: rows.filter((row) => row.diagnostics === 0 && row.findings === 0).length,
  withDiagnostics: rows.filter((row) => row.diagnostics > 0).length,
  withFindings: rows.filter((row) => row.findings > 0).length,
  families,
  distributions,
  meanFeatureF1: rows.reduce((sum, row) => sum + row.featureF1, 0) / Math.max(1, rows.length),
  exactRows: rows.filter((row) => row.exactFamilies.length === FEATURE_FAMILIES.length).length,
  rows,
};
writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);

const percent = (value: number): string => (value * 100).toFixed(1);
const lines: string[] = [
  '# Corpus feature fidelity',
  '',
  `${report.count} documents scored against the scene oracle. ${report.clean} are clean (0 diagnostics, 0 verifyHtml findings). ${report.exactRows} match every feature family exactly.`,
  '',
  '| Family | Items | Precision | Recall | F1 | Exact rows |',
  '| --- | ---: | ---: | ---: | ---: | ---: |',
  ...families.map((family) => {
    const items = family.truePositive + family.falseNegative;
    return `| ${family.family} | ${items} | ${percent(family.precision)} | ${percent(family.recall)} | ${percent(family.f1)} | ${family.exactRows}/${report.count} |`;
  }),
  '',
  `Mean per-row F1 across the nine families: ${percent(report.meanFeatureF1)}.`,
  '',
  'Per-row F1 distribution over the corpus:',
  '',
  '| Family | min | p25 | median | p75 | max |',
  '| --- | ---: | ---: | ---: | ---: | ---: |',
  ...FEATURE_FAMILIES.map((family) => {
    const distribution = distributions[family];
    return `| ${family} | ${percent(distribution.min)} | ${percent(distribution.p25)} | ${percent(distribution.median)} | ${percent(distribution.p75)} | ${percent(distribution.max)} |`;
  }),
  '',
  '| Slug | Diagnostics | verifyHtml | Mismatched families |',
  '| --- | ---: | ---: | --- |',
  ...rows.map((row) => {
    const mismatched = row.families.filter((family) => family.exact === 0).map((family) => family.family);
    return `| ${row.slug} | ${row.diagnostics} | ${row.findings} | ${mismatched.join(', ') || '-'} |`;
  }),
];
writeFileSync(markdown, `${lines.join('\n')}\n`);
console.log(
  JSON.stringify(
    {
      output,
      markdown,
      count: report.count,
      clean: report.clean,
      exactRows: report.exactRows,
      meanFeatureF1: Number(report.meanFeatureF1.toFixed(4)),
      families: families.map((family) => ({ family: family.family, f1: Number(family.f1.toFixed(4)) })),
    },
    null,
    2,
  ),
);
