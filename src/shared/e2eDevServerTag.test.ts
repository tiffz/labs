import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { e2eLegs } from '../../scripts/e2eRepeat.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import { workflowJobSteps } from '../../scripts/e2eReach.mjs';

/**
 * React and MUI print most warnings only in a development build. CI's smoke legs test a production
 * build, so there a browser test that asserts "no console errors" passes whatever React has to say.
 * Such a test carries `{ tag: '@dev-server' }`, and CI's `visual` leg runs it on the dev server too.
 * This finds every test that reads the console, itself or through a helper, and lacks the tag.
 */
const ROOT = path.resolve(__dirname, '../..');
const TAG = '@dev-server';

/** Helpers that read only messages every build prints, and why. */
const SAME_ON_EVERY_BUILD: Record<string, string> = {
  collectFailedBlobLoads: 'the browser itself reports a failed load',
};

type Source = { file: string; text: string };

/** `page.on('console', …)`, `waitForEvent('console')`, `page.consoleMessages()`, `console.error = …`. */
function readsConsole(node: ts.Node): boolean {
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    return /\bconsole\.(error|warn)$/.test(node.left.getText());
  }
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false;
  const [first] = node.arguments;
  return node.expression.name.text === 'consoleMessages' || (!!first && ts.isStringLiteralLike(first) && first.text === 'console');
}

/** The name of a function, however it was declared. */
function functionName(node: ts.Node): string | undefined {
  if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) return node.name?.getText();
  const isFunction = ts.isArrowFunction(node) || ts.isFunctionExpression(node);
  return isFunction && ts.isVariableDeclaration(node.parent) ? node.parent.name.getText() : undefined;
}

/** Tests that read the console without the tag, as `file: title`. */
function untagged(sources: Source[]): string[] {
  const trees = sources.map(({ file, text }) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  const helpers = new Set<string>();
  const found = new Set<string>();

  /** Follow one read outwards: to the test it is in, or to the helper whose callers to check next. */
  const follow = (read: ts.Node, file: string) => {
    let place = '(outside any test)';
    for (let node = read.parent; node; node = node.parent) {
      const name = functionName(node);
      if (name) return void (name in SAME_ON_EVERY_BUILD || helpers.add(name));
      if (!ts.isCallExpression(node) || !/^test\b/.test(node.expression.getText())) continue;
      const labels = node.arguments.filter((arg) => !ts.isFunctionLike(arg)).map((arg) => arg.getText());
      if (labels.some((label) => label.includes(TAG))) return;
      if (place.startsWith('(')) place = labels[0] ?? node.expression.getText();
    }
    found.add(`${file}: ${place}`);
  };
  const visit = (node: ts.Node, file: string) => {
    if (ts.isImportSpecifier(node) && node.propertyName && helpers.has(node.propertyName.text)) helpers.add(node.name.text);
    const usesHelper =
      ts.isIdentifier(node) && helpers.has(node.text) && !ts.isImportSpecifier(node.parent) &&
      (node.parent as ts.NamedDeclaration).name !== node;
    const callsHelper = ts.isPropertyAccessExpression(node) && helpers.has(node.name.text);
    if (readsConsole(node) || usesHelper || callsHelper) follow(node, file);
    ts.forEachChild(node, (child) => visit(child, file));
  };
  for (let known = -1; known !== helpers.size; ) {
    known = helpers.size;
    for (const tree of trees) visit(tree, tree.fileName);
  }
  return [...found].sort();
}

const list = (dir: string) => readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' }).map((f) => path.posix.join(dir, f));
/** `*.live.ts` checks the deployed site, on a config of its own. */
const E2E_SOURCES: Source[] = [...list('e2e'), ...list('src').filter((f) => f.includes('/e2e/'))]
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.live.ts') && !f.endsWith('.test.ts'))
  .map((file) => ({ file, text: readFileSync(path.join(ROOT, file), 'utf8') }));

describe('browser tests that need a development build', () => {
  it('all carry the tag', () => {
    expect(E2E_SOURCES.length).toBeGreaterThan(100);
    expect(untagged(E2E_SOURCES), `add { tag: '${TAG}' } after the title (docs/E2E_SMOKE_CONVENTIONS.md § CI)`).toEqual([]);
  });

  describe('a test that reads the console', () => {
    const listen = "page.on('console', (m) => errors.push(m.text()));";
    const helper: Source = { file: 'e2e/helpers/h.ts', text: `export function watch(page) { ${listen} }\nexport const outer = (page) => watch(page);` };
    const problems = (text: string) => untagged([{ file: 'e2e/a.spec.ts', text }, helper]);

    it.each([
      ['itself', `test('t', async ({ page }) => { ${listen} });`, "'t'"],
      ['by waiting for a message', "test('t', async ({ page }) => { await page.waitForEvent('console'); });", "'t'"],
      ['afterwards', "test('t', async ({ page }) => { expect(await page.consoleMessages()).toEqual([]); });", "'t'"],
      ['by replacing console.error', "test('t', async ({ page }) => { await page.evaluate(() => { window.console.error = log; }); });", "'t'"],
      ['through a helper', "import { watch } from './helpers/h';\ntest('t', async ({ page }) => { watch(page); });", "'t'"],
      ['through a renamed helper', "import { watch as w } from './helpers/h';\ntest('t', async ({ page }) => { w(page); });", "'t'"],
      ['through a helper of a helper', "test('t', async ({ page }) => { helpers.outer(page); });", "'t'"],
      ['in a beforeEach', `test.describe('d', () => { test.beforeEach(({ page }) => { ${listen} }); test('t', () => {}); });`, 'test.beforeEach'],
      ['with another tag', `test('t', { tag: '@soak' }, async ({ page }) => { ${listen} });`, "'t'"],
    ])('%s is found', (_how, text, name) => {
      expect(problems(text)).toEqual([`e2e/a.spec.ts: ${name}`]);
    });

    it.each([
      ['its own tag', `test('t', { tag: '${TAG}' }, async ({ page }) => { ${listen} });`],
      ['the tag among others', `test('t', { tag: ['@slow', '${TAG}'] }, async ({ page }) => { watch(page); });`],
      ["its describe's tag", `test.describe('d', { tag: '${TAG}' }, () => { test('t', ({ page }) => { ${listen} }); });`],
      ['no need of one', "test('t', async ({ page }) => { page.on('pageerror', log); console.error('x'); });"],
    ])('is fine with %s', (_why, text) => {
      expect(problems(text)).toEqual([]);
    });
  });

  it('run on the dev server in a leg that every e2e run starts, and a failure there fails the leg', () => {
    const ci = readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    const { scripts } = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(scripts['test:e2e:dev-server']).toBe(`playwright test --project=e2e --grep ${TAG} --grep-invert "@soak|@flaky"`);

    const steps: { name: string; if: string; run: string }[] = workflowJobSteps(ci, 'e2e-legs');
    const step = steps.filter((s) => s.run.includes('test:e2e:dev-server'));
    expect(step.map((s) => s.if.replace(/"/g, ''))).toEqual(["!cancelled() && matrix.leg == 'visual'"]);
    const text = ci.split(`- name: ${step[0].name}\n`)[1].split('- name:')[0];
    expect(text).not.toContain('continue-on-error');
    for (const mode of ['full', 'scoped']) expect(e2eLegs([], mode)).toContain('visual');
    // Only a smoke leg serves the built site (playwright.config.ts).
    expect(ci.match(/LABS_E2E_PREVIEW: .*/g)).toEqual(["LABS_E2E_PREVIEW: ${{ startsWith(matrix.leg, 'smoke-') && '1' || '' }}"]);
  });
});
