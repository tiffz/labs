#!/usr/bin/env node
/**
 * The pages that ship (every `index.html` under `src`, see `lib/appPages.mjs`) and the rows of
 * `e2e/routeRegistry.ts` must match. A page without a row ships with no browser test; a row without a
 * page tests a 404.
 */
import { listAppPages, routeOfPage } from './lib/appPages.mjs';
import { parseRouteRegistry } from './lib/parseRouteRegistry.mjs';

const pages = new Set(listAppPages().map(routeOfPage));
const rows = new Set(parseRouteRegistry().map(({ route }) => route.split(/[?#]/)[0]));
const problems = [
  ...[...pages].filter((route) => !rows.has(route)).map((route) => `${route} ships but has no row`),
  ...[...rows].filter((route) => !pages.has(route)).map((route) => `${route} has a row but no page`),
];
if (rows.size === 0) problems.push('read no rows: did the file change shape?');

for (const problem of problems) console.error(`::error title=Registry drift::e2e/routeRegistry.ts: ${problem}`);
if (problems.length > 0) process.exit(1);
console.log(`check:registry-drift: ${pages.size} pages, each with a row in e2e/routeRegistry.ts.`);
