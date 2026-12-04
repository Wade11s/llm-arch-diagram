import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CORPUS_PATHS = ['images', 'reproduction'];

const listed = spawnSync('git', ['-C', PACKAGE, 'ls-files', '--', ...CORPUS_PATHS], { encoding: 'utf8' });
if (listed.status !== 0) throw new Error(`git ls-files exited ${String(listed.status)}: ${listed.stderr}`);
const tracked = listed.stdout.split('\n').filter(Boolean);
if (tracked.length > 0) {
  const shown = tracked.slice(0, 5).join(', ');
  throw new Error(
    `the evidence corpus must never be tracked; found ${tracked.length} file(s) under ${CORPUS_PATHS.join(', ')}: ${shown}${tracked.length > 5 ? ', …' : ''}`,
  );
}
console.log(`corpus-untracked: ok (${CORPUS_PATHS.join(', ')} not tracked)`);
