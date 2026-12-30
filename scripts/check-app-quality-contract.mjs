#!/usr/bin/env node
/**
 * Enforces new-app quality checklist: registry ↔ filesystem sync, CUJs, shell hardening.
 * See docs/LIGHTHOUSE_AUDIT.md and .agents/skills/labs-new-micro-app/SKILL.md
 */
import fs from 'node:fs';
import path from 'node:path';
import { listAppPages, routeOfPage } from './lib/appPages.mjs';
import { parseRouteRegistry } from './lib/parseRouteRegistry.mjs';

const root = process.cwd();
const failures = [];

function routePathname(route) {
  const base = route.split('?')[0].split('#')[0];
  return base.endsWith('/') ? base : `${base}/`;
}

function read(relPath) {
  return fs.readFileSync(path.join(root, relPath), 'utf8');
}

function exists(relPath) {
  return fs.existsSync(path.join(root, relPath));
}

const registry = parseRouteRegistry(root);
const smokeRoutes = new Set(registry.filter((r) => r.smoke).map((r) => routePathname(r.route)));
const allRoutes = new Set(registry.map((r) => routePathname(r.route)));
const appPages = listAppPages(root);
const viteConfig = read('vite.config.ts');

for (const page of appPages) {
  const rel = `src/${page}`;
  const route = routeOfPage(page);
  const isHome = route === '/';
  const topApp = page.split('/')[0];

  if (!allRoutes.has(route)) {
    failures.push(`${rel} (${route}) missing from e2e/routeRegistry.ts`);
  } else if (!smokeRoutes.has(route)) {
    failures.push(`${rel} (${route}) must have smoke: true in routeRegistry.ts`);
  }

  if (!viteConfig.includes(rel)) {
    failures.push(`vite.config.ts must register ${rel}`);
  }

  if (!isHome) {
    for (const doc of [`src/${topApp}/README.md`, `src/${topApp}/CUJs.md`]) {
      if (!exists(doc)) {
        failures.push(`${doc} required for micro-app ${topApp}`);
      }
    }

    const mainPath = `src/${topApp}/main.tsx`;
    if (!exists(mainPath)) {
      failures.push(`${mainPath} required for micro-app ${topApp}`);
    } else {
      const mainText = read(mainPath);
      if (!mainText.includes('LabsErrorBoundary')) {
        failures.push(`${mainPath} must wrap root in LabsErrorBoundary`);
      }
      if (!mainText.includes('installLabsCrashHandlers(')) {
        failures.push(`${mainPath} must call installLabsCrashHandlers()`);
      }
      if (!/<(React\.)?StrictMode\b/.test(mainText)) {
        failures.push(`${mainPath} must wrap root in React.StrictMode`);
      }
      if (!mainText.includes("import '../shared/styles/labsChrome.css'")) {
        failures.push(`${mainPath} must import labsChrome.css`);
      }
      if (!mainText.includes('appSharedThemes.css')) {
        failures.push(`${mainPath} must import appSharedThemes.css`);
      }
    }
  }
}

for (const { route } of registry) {
  const pathname = routePathname(route);
  if (pathname === '/') {
    if (!exists('src/index.html')) {
      failures.push('routeRegistry / requires src/index.html');
    }
    continue;
  }
  const normalized = pathname.endsWith('/') ? pathname.slice(1, -1) : pathname.slice(1);
  const htmlPath = `src/${normalized}/index.html`;
  if (!exists(htmlPath)) {
    failures.push(`routeRegistry ${route} has no matching ${htmlPath}`);
  }
}

if (failures.length > 0) {
  console.error('App quality contract check failed:\n');
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log(`App quality contract check passed (${appPages.length} entries, ${smokeRoutes.size} smoke routes).`);
