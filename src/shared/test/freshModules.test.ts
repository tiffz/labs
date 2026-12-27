import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

/**
 * Two files that share a worker must not share module state. Their run needs a Vitest of its own with
 * one worker: in a normal run the pair may land on different workers and pass whatever the setup does.
 */
it('gives each file in the shared group fresh modules', { timeout: 60_000 }, () => {
  const root = resolve(__dirname, '../../..');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('VITEST')));
  const json = execFileSync(
    process.execPath,
    ['node_modules/vitest/vitest.mjs', 'run', '--project=shared', '--reporter=json', 'src/shared/test/moduleLeak/'],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...env, LABS_VITEST_WORKERS: '1', CI: '' } },
  );
  const report = JSON.parse(json.slice(json.indexOf('{"')));
  expect(report).toMatchObject({ numPassedTests: 2, numFailedTests: 0 });
});
