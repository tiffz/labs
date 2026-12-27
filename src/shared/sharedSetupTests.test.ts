import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { canShareSetup, listSharedSetupTests } from '../../scripts/sharedSetupTests.mjs';

/** `scripts/sharedSetupTests.mjs`: only a test that leaves nothing behind may share a worker. */

it('lets a test of plain logic share setup', () => {
  expect(canShareSetup(`import { it, vi } from 'vitest';\nit('adds', () => { const spy = vi.fn(); add(1, spy); });`)).toBe(true);
});

it.each([
  `// @vitest-environment jsdom`,
  `vi.mock('./clock', () => ({}));`,
  `vi\n  .mock('./clock');`,
  `vi.doMock('./clock');`,
  `vi.resetModules();`,
  `vi.stubGlobal('fetch', fake);`,
  `vi.stubEnv('MODE', 'x');`,
  `vi.useFakeTimers();`,
  `vi.setSystemTime(0);`,
  `vi.spyOn(console, 'warn');`,
  `globalThis.fetch = fake;`,
  `global.fetch = fake;`,
  `process.env.TZ = 'UTC';`,
  `Object.defineProperty(navigator, 'onLine', { value: false });`,
  `Array.prototype.at = fake;`,
  `import 'fake-indexeddb/auto';`,
])('keeps a test isolated when it contains %j', (source) => {
  expect(canShareSetup(source)).toBe(false);
});

it('finds test files in every folder and skips the rest', () => {
  const root = mkdtempSync(join(tmpdir(), 'shared-setup-'));
  try {
    mkdirSync(join(root, 'app', 'node_modules'), { recursive: true });
    writeFileSync(join(root, 'b.test.ts'), 'plain');
    writeFileSync(join(root, 'app', 'a.test.tsx'), 'plain');
    writeFileSync(join(root, 'app', 'mocks.test.ts'), `vi.mock('./x')`);
    writeFileSync(join(root, 'app', 'code.ts'), 'plain');
    writeFileSync(join(root, 'app', 'node_modules', 'c.test.ts'), 'plain');
    expect(listSharedSetupTests(root)).toEqual(['app/a.test.tsx', 'b.test.ts']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
