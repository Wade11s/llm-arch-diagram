import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const outputIndex = process.argv.indexOf('--output');
const output = resolve(outputIndex < 0 ? join(HERE, 'system-font-advances.json') : process.argv[outputIndex + 1]);
const config = { taskSpace: 'atlas-visual-parity', output };
const source = `const CONFIG = ${JSON.stringify(config)};\n${readFileSync(join(HERE, 'system-font-browser.mjs'), 'utf8')}`;
const measured = spawnSync('ego-browser', ['nodejs'], { input: source, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
if (measured.stdout) process.stdout.write(measured.stdout);
if (measured.stderr) process.stderr.write(measured.stderr);
if (measured.error) throw measured.error;
if (measured.status !== 0) throw new Error(`ego-browser exited ${measured.status}`);
const taskSpaceId = Number(/"taskSpaceId":(\d+)/.exec(`${measured.stdout}${measured.stderr}`)?.[1]);
if (!Number.isInteger(taskSpaceId)) throw new Error('browser did not report a TaskSpace id');
const finished = spawnSync('ego-browser', ['nodejs'], {
  input: `const task = await taskSpace(${taskSpaceId}); await task.finish({ keep: [] }); console.log({ finished: ${taskSpaceId} });`,
  encoding: 'utf8',
});
if (finished.stdout) process.stdout.write(finished.stdout);
if (finished.stderr) process.stderr.write(finished.stderr);
if (finished.error) throw finished.error;
if (finished.status !== 0) throw new Error(`failed to finish TaskSpace ${taskSpaceId}`);
