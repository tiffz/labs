#!/usr/bin/env node
/**
 * What the browser must fetch before an app can draw: the scripts and styles its built index.html
 * names, in gzip KB.
 *
 *   npm run report:bundle-size                        Build, then list every app.
 *   npm run report:bundle-size -- --skip-build        Use the dist/ that is there.
 *   npm run report:bundle-size -- --skip-build --check             Fail on growth (CI and presubmit).
 *   npm run report:bundle-size -- --skip-build --update-baseline   Record the current numbers.
 *
 * An app fails when it grows by over 10% and 20 KB, or has no line in docs/bundle-size-baseline.json.
 * There is one tier and no warnings: Linux and macOS agree to within 3 KB, so there is no noise to allow
 * for, and nobody read the warnings. The old limit of 25% let Zines load its 175 KB PDF library before
 * the first paint, while its own code said it loaded only on export.
 *
 * `check:page-load` is the partner: it counts everything a visit downloads, whenever it arrives.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const DIST = resolve('dist');
const BASELINE_PATH = resolve('docs/bundle-size-baseline.json');
const GROWTH = 0.1;
const GROWTH_FLOOR_KB = 20;

/** The scripts and styles a built page asks for before it can draw. */
export function firstPaintFiles(html) {
  const files = html.matchAll(
    /(?:src|href)="\/((?:js|css|scripts)\/[^"]+\.(?:js|css))"/g
  );
  return [...new Set([...files].map((match) => match[1]))];
}

/** Every built page as its route: `/`, `/encore/`, `/drums/universal_tom/`. */
function builtRoutes(directory = DIST, route = '/') {
  const inner = readdirSync(directory, { withFileTypes: true }).filter(
    (entry) => entry.isDirectory()
  );
  return [
    ...(existsSync(join(directory, 'index.html')) ? [route] : []),
    ...inner.flatMap((entry) =>
      builtRoutes(join(directory, entry.name), `${route}${entry.name}/`)
    ),
  ];
}

function firstPaintKb(route) {
  const files = firstPaintFiles(
    readFileSync(join(DIST, route, 'index.html'), 'utf8')
  );
  const bytes = files.map(
    (file) => gzipSync(readFileSync(join(DIST, file))).length
  );
  return Math.round(bytes.reduce((sum, size) => sum + size, 0) / 1024);
}

/** What is wrong with one app's number, in words, or null. */
export function findProblem(route, kb, recordedKb) {
  const update =
    '`npm run report:bundle-size -- --skip-build --update-baseline`';
  if (recordedKb === undefined)
    return `${route} has no baseline: run ${update}`;
  if (kb <= recordedKb * (1 + GROWTH) || kb <= recordedKb + GROWTH_FLOOR_KB)
    return null;
  return `${route} needs ${kb} KB before it can draw, up from ${recordedKb} KB: import the new part when it is used, or record why with ${update}`;
}

function main() {
  if (!process.argv.includes('--skip-build'))
    execSync('npm run build', { stdio: 'inherit' });
  if (!existsSync(join(DIST, 'js'))) {
    console.error('bundle-size-report: dist/js not found after build');
    process.exit(1);
  }
  const sizes = builtRoutes()
    .map((route) => [route, firstPaintKb(route)])
    // `/pulse/` and its like only send the reader on, and load nothing.
    .filter(([, kb]) => kb > 0);

  if (process.argv.includes('--update-baseline')) {
    const byRoute = [...sizes].sort(([a], [b]) => a.localeCompare(b));
    writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify(Object.fromEntries(byRoute), null, 2)}\n`
    );
  }
  const recorded = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
  for (const [route, kb] of [...sizes].sort((a, b) => b[1] - a[1]))
    console.log(
      `${route.padEnd(24)} ${String(kb).padStart(5)} KB before first paint (recorded ${recorded[route] ?? 'nothing'})`
    );

  const problems = sizes
    .map(([route, kb]) => findProblem(route, kb, recorded[route]))
    .filter(Boolean);
  for (const problem of problems)
    console.log(`::error title=First paint::${problem}`);
  if (process.argv.includes('--check') && problems.length > 0)
    process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
