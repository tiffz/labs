import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types for this export
import { listAppPages } from '../../scripts/lib/appPages.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const copy = mkdtempSync(path.join(tmpdir(), 'new-app-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));

const run = (script: string, ...args: string[]) =>
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', script), ...args], { cwd: copy, encoding: 'utf8' });

it('makes an app that passes the app checks and edits at most 6 shared files', () => {
  const pages = (listAppPages(ROOT) as string[]).flatMap((page) =>
    ['index.html', 'main.tsx', 'README.md', 'CUJs.md'].map((file) => path.join('src', path.dirname(page), file)),
  );
  const shared = ['vite.config.ts', 'src/shared/templates', 'src/shared/ui/theme/appTheme.ts', 'e2e/routeRegistry.ts', 'docs', 'public/icons'];
  for (const file of [...pages, ...shared]) {
    // Nested pages and the home page have no docs of their own.
    try {
      cpSync(path.join(ROOT, file), path.join(copy, file), { recursive: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  const report = run('new-app.mjs', 'zz-new-app', "Zoë's Tuner 2");
  const files = (heading: string) => report.split(`${heading}:\n`)[1]!.split('\n\n')[0]!.match(/^ {2}\S+$/gm)!;
  expect(files('Edited').length).toBeLessThanOrEqual(6);

  run('check-app-quality-contract.mjs');
  run('check-registry-drift.mjs');
  const app = readFileSync(path.join(copy, 'src/zz-new-app/App.tsx'), 'utf8');
  const html = readFileSync(path.join(copy, 'src/zz-new-app/index.html'), 'utf8');
  expect(html).toContain('content="noindex"');
  // spaGuardrails.test.ts reads comments too, and the starter once named the link it forbids in one.
  expect(html).not.toContain('fonts.googleapis.com');
  expect(app).toMatch(/<main id="main"[\s\S]*<SkipToMain \/>[\s\S]*<h1>\{"Zoë's Tuner 2"\}<\/h1>/);
  expect(app + html).not.toContain('TODO');
  const main = readFileSync(path.join(copy, 'src/zz-new-app/main.tsx'), 'utf8');
  expect(main).toContain('<LabsKeyboardShortcutsHost');
  expect(main).toContain('<LabsUndoProvider>');

  const refused = [['zz-new-app', 'Again'], ['main', 'Main'], ['comic-pdf', 'Comic'], ['guitar', 'Guitar', 'Tuner']];
  for (const args of refused) expect(() => run('new-app.mjs', ...args), args.join(' ')).toThrow();
});
