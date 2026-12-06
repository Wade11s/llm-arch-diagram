import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(HERE, '..');
const ledger = JSON.parse(readFileSync(join(PACKAGE, 'docs', 'corpus', 'ledger.json'), 'utf8')) as {
  readonly schema: string;
  readonly count: number;
  readonly corpus: string;
  readonly rows: readonly { readonly slug: string; readonly verdict: string; readonly gaps: readonly string[]; readonly evidence: readonly { readonly reference: string }[] }[];
  readonly proposals: readonly { readonly id: string; readonly requestingSlugs: readonly string[]; readonly rejectedAlternatives: readonly unknown[] }[];
  readonly totals: { readonly verdicts: Readonly<Record<string, number>> };
  readonly noiseFloor: { readonly medianSsim: number; readonly minSsim: number };
};
const census = JSON.parse(readFileSync(join(PACKAGE, 'docs', 'corpus', 'census.json'), 'utf8')) as {
  readonly rows: readonly { readonly slug: string }[];
};
const noise = JSON.parse(readFileSync(join(PACKAGE, 'docs', 'corpus', 'noise-floor.json'), 'utf8')) as {
  readonly summary: { readonly ssim: { readonly median: number; readonly min: number } };
};
const failures: string[] = [];
if (ledger.schema !== 'llm-arch-diagram.corpus-ledger/1') failures.push(`schema ${ledger.schema}`);
if (ledger.count !== 132 || ledger.rows.length !== 132) failures.push(`count ${ledger.count}, rows ${ledger.rows.length}`);
if (isAbsolute(ledger.corpus)) failures.push(`corpus path is absolute: ${ledger.corpus}`);
const corpus = resolve(PACKAGE, ledger.corpus);
const slugs = new Set(ledger.rows.map((row) => row.slug));
if (slugs.size !== 132) failures.push(`unique slugs ${slugs.size}`);
for (const row of census.rows) if (!slugs.has(row.slug)) failures.push(`missing row ${row.slug}`);
if (Math.abs(ledger.noiseFloor.medianSsim - noise.summary.ssim.median) > 0.000001) failures.push(`ledger noise median ${ledger.noiseFloor.medianSsim} != ${noise.summary.ssim.median}`);
if (Math.abs(ledger.noiseFloor.minSsim - noise.summary.ssim.min) > 0.000001) failures.push(`ledger noise min ${ledger.noiseFloor.minSsim} != ${noise.summary.ssim.min}`);
for (const row of ledger.rows) {
  if (!['expressible', 'syntax-gap', 'layout-gap', 'authoring-ergonomics-gap'].includes(row.verdict)) failures.push(`verdict ${row.slug}`);
  for (const entry of row.evidence) {
    if (!existsSync(join(corpus, entry.reference))) failures.push(`reference ${row.slug}: ${entry.reference}`);
  }
}
const verdicts = { expressible: 0, 'syntax-gap': 0, 'layout-gap': 0, 'authoring-ergonomics-gap': 0 };
for (const row of ledger.rows) verdicts[row.verdict as keyof typeof verdicts] += 1;
for (const [key, value] of Object.entries(verdicts)) if (ledger.totals.verdicts[key] !== value) failures.push(`total ${key}: ${ledger.totals.verdicts[key]} != ${value}`);
for (const proposal of ledger.proposals) {
  if (proposal.requestingSlugs.length < 3) failures.push(`proposal ${proposal.id} has ${proposal.requestingSlugs.length} requesters`);
  if (proposal.rejectedAlternatives.length < 2) failures.push(`proposal ${proposal.id} has ${proposal.rejectedAlternatives.length} alternatives`);
  for (const slug of proposal.requestingSlugs) if (!slugs.has(slug)) failures.push(`proposal ${proposal.id} names ${slug}`);
}
const files = readdirSync(join(PACKAGE, 'docs', 'corpus')).filter((name) => name.startsWith('ledger'));
if (files.length < 2) failures.push(`ledger files ${files.join(', ')}`);
console.log(JSON.stringify({ rows: ledger.rows.length, verdicts, proposals: ledger.proposals.length, corpus: ledger.corpus, failures: failures.slice(0, 20), failureCount: failures.length }, null, 2));
if (failures.length > 0) process.exit(1);
