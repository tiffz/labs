#!/usr/bin/env node
/* global document, getComputedStyle, window -- the probes run in the page */
/**
 * What a first visit to each app downloads, and what moves while its fonts arrive.
 *
 *   npm run check:page-load                       Compare the built site with docs/page-load-baseline.json.
 *   npm run check:page-load -- --update-baseline  Record the current numbers.
 *
 * The bundle size gate counts scripts and styles only. A 4 MB icon font sat in every app for months
 * without tripping it. This loads the built pages in a phone-sized Chromium and fails when:
 *
 * - an app downloads over 10% and 30 KB more than its baseline;
 * - an app's content jumps while its fonts load (layout shift over 0.05);
 * - an icon on screen never draws.
 *
 * Fonts are held back until the page has painted, so the jump shows on a fast machine too. Fonts that
 * only some systems own are hidden, so a Mac and the CI runner count the same downloads.
 */
import { createServer } from 'node:http';
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';

const DIST = resolve('dist');
const BASELINE_PATH = resolve('docs/page-load-baseline.json');
const GROWTH = 0.1;
const GROWTH_FLOOR_KB = 30;
const MAX_SHIFT = 0.05;
const FONT_HOLD_MS = 700;
const SETTLE_MS = 1500;
const PARALLEL = 4;

/** Apps left out, each with the reason. */
const SKIPPED = {
  '/muscle/':
    'streams about 20 MB of 3D models, and a runner without a graphics card cannot draw them in time',
};

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.glb': 'model/gltf-binary',
};
const COMPRESSED = new Set(['.html', '.js', '.css', '.json', '.svg']);

/**
 * A Mac stops at its own font in `-apple-system, 'Segoe UI', Roboto`. Other devices go on and
 * download Roboto: up to 90 KB that a Mac would never count. `system-ui` stays: every system has one.
 */
const SYSTEM_FONTS =
  /(?<![\w-])(?:-apple-system|BlinkMacSystemFont|SF Pro (?:Text|Display)|Segoe UI|Helvetica Neue|Helvetica)(?![\w-])/g;
const NAMES_FONTS = new Set(['.html', '.js', '.css']);

/** Styles or scripts as a device without those fonts would act on them. */
export const hideSystemFonts = (source) =>
  source.replace(SYSTEM_FONTS, 'NoSuchFont');

/** Serves a built site compressed, as GitHub Pages does. */
export function serveDist(dist = DIST) {
  const cache = new Map();
  const server = createServer((request, response) => {
    let path = decodeURIComponent(
      new URL(request.url, 'http://localhost').pathname
    );
    if (path.endsWith('/')) path += 'index.html';
    const file = join(dist, path);
    if (
      !file.startsWith(dist + sep) ||
      !existsSync(file) ||
      statSync(file).isDirectory()
    ) {
      response.writeHead(404).end();
      return;
    }
    const extension = extname(file);
    const zip = COMPRESSED.has(extension);
    if (!cache.has(file)) {
      const body = NAMES_FONTS.has(extension)
        ? hideSystemFonts(readFileSync(file, 'utf8'))
        : readFileSync(file);
      cache.set(file, zip ? gzipSync(body) : body);
    }
    response.writeHead(200, {
      'content-type': TYPES[extension] ?? 'application/octet-stream',
      ...(zip && { 'content-encoding': 'gzip' }),
    });
    response.end(cache.get(file));
  });
  return new Promise((done) =>
    server.listen(0, '127.0.0.1', () => done(server))
  );
}

/** Layout shift the way Chrome scores a page: the worst burst, not the sum. */
export function worstBurst(shifts) {
  let worst = 0;
  let burst = 0;
  let start = 0;
  let last = -Infinity;
  for (const { time, value } of shifts) {
    if (time - last > 1000 || time - start > 5000) {
      burst = 0;
      start = time;
    }
    burst += value;
    last = time;
    worst = Math.max(worst, burst);
  }
  return worst;
}

/**
 * What a visitor downloads: each file once. Holding the fonts back makes Playwright turn the browser
 * cache off, so a font asked for twice arrives twice here and once for everyone else.
 */
export function firstDownloads(files) {
  const sizes = new Map();
  for (const { url, bytes } of files)
    sizes.set(url, Math.max(bytes, sizes.get(url) ?? 0));
  return [...sizes.values()].reduce((sum, bytes) => sum + bytes, 0);
}

async function measure(browser, origin, route) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    await context.route(
      (url) => url.origin !== origin,
      (r) => r.abort()
    );
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.__shifts = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const node = entry.sources?.[0]?.node;
          const element = node?.nodeType === 1 ? node : node?.parentElement;
          window.__shifts.push({
            time: entry.startTime,
            value: entry.value,
            element: element
              ? `${element.tagName.toLowerCase()}.${element.classList?.[0] ?? ''}`
              : '?',
          });
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    let releaseFonts = () => {};
    const fontsReleased = new Promise((done) => (releaseFonts = done));
    await page.route('**/*.woff2', async (r) => {
      await fontsReleased;
      await r.continue();
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    const urls = new Map();
    const files = [];
    cdp.on('Network.requestWillBeSent', ({ requestId, request }) =>
      urls.set(requestId, request.url)
    );
    cdp.on('Network.loadingFinished', ({ requestId, encodedDataLength }) =>
      files.push({
        url: urls.get(requestId) ?? requestId,
        bytes: encodedDataLength,
      })
    );
    await page.goto(origin + route, { waitUntil: 'commit' });
    await page.waitForFunction(
      () => performance.getEntriesByName('first-contentful-paint').length > 0,
      undefined,
      { timeout: 15_000, polling: 100 }
    );
    await page.waitForTimeout(FONT_HOLD_MS);
    releaseFonts();
    await page
      .waitForLoadState('networkidle', { timeout: 10_000 })
      .catch(() => {});
    // Icons show once their font is ready, and a busy machine can take longer than the settle time
    // to get there. A font that never arrives still fails, below.
    await page
      .waitForFunction(
        () => !document.documentElement.classList.contains('icons-pending'),
        undefined,
        { timeout: 10_000 }
      )
      .catch(() => {});
    await page.waitForTimeout(SETTLE_MS);
    const { shifts, hiddenIcons } = await page.evaluate(() => {
      // An icon that has not drawn shows its name instead, far wider than one glyph.
      const glyphWidth = (icon) => {
        const range = document.createRange();
        range.selectNodeContents(icon);
        return range.getBoundingClientRect().width;
      };
      return {
        shifts: window.__shifts,
        hiddenIcons: [
          ...document.querySelectorAll(
            '.material-symbols-outlined, .material-icons'
          ),
        ]
          .filter((icon) => icon.checkVisibility({ visibilityProperty: true }))
          .filter(
            (icon) =>
              document.documentElement.classList.contains('icons-pending') ||
              glyphWidth(icon) >
                parseFloat(getComputedStyle(icon).fontSize) * 1.5
          )
          .map((icon) => icon.textContent.trim()),
      };
    });
    const worst = [...shifts].sort((a, b) => b.value - a.value)[0];
    return {
      route,
      kb: Math.round(firstDownloads(files) / 1024),
      shift: Number(worstBurst(shifts).toFixed(3)),
      moved: worst?.element,
      hiddenIcons,
    };
  } finally {
    await context.close();
  }
}

/** `/drums/` for `dist/drums/index.html`. Reading the build covers a new app without listing it. */
function builtRoutes(directory = DIST, depth = 0) {
  const here = existsSync(join(directory, 'index.html'))
    ? [`/${relative(DIST, directory)}/`.replace('//', '/')]
    : [];
  if (depth === 2) return here;
  const inner = readdirSync(directory, { withFileTypes: true }).filter(
    (entry) => entry.isDirectory()
  );
  return [
    ...here,
    ...inner.flatMap((entry) =>
      builtRoutes(join(directory, entry.name), depth + 1)
    ),
  ];
}

/** `/pulse/` and its like only send the reader on to the app's new address. */
const isRedirect = (route) =>
  /location\.replace\(/.test(
    readFileSync(join(DIST, route, 'index.html'), 'utf8')
  );

/** What is wrong with one app's numbers, in words. */
export function findProblems({ kb, shift, moved, hiddenIcons }, recordedKb) {
  const problems = [];
  if (recordedKb === undefined)
    problems.push(
      'has no baseline: run `npm run check:page-load -- --update-baseline`'
    );
  else if (
    kb > recordedKb * (1 + GROWTH) &&
    kb > recordedKb + GROWTH_FLOOR_KB
  ) {
    problems.push(
      `downloads ${kb} KB, up from ${recordedKb} KB: load the new part when it is needed, or record why with --update-baseline`
    );
  }
  if (shift > MAX_SHIFT) {
    problems.push(
      `jumps while it loads (${shift}, limit ${MAX_SHIFT}); ${moved} moved most: hold its space, or give its font a stand-in (src/shared/ui/fonts/fallbackFonts.css)`
    );
  }
  if (hiddenIcons.length > 0)
    problems.push(`shows no glyph for: ${hiddenIcons.join(', ')}`);
  return problems;
}

async function main() {
  const routes = builtRoutes().filter(
    (route) => !isRedirect(route) && !(route in SKIPPED)
  );
  const server = await serveDist();
  const browser = await chromium.launch();
  const rows = [];
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const queue = [...routes];
    const work = async () => {
      while (queue.length > 0)
        rows.push(await measure(browser, origin, queue.shift()));
    };
    await Promise.all(Array.from({ length: PARALLEL }, work));
  } finally {
    await browser.close();
    server.close();
  }
  rows.sort((a, b) => a.route.localeCompare(b.route));

  if (process.argv.includes('--update-baseline')) {
    writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify(Object.fromEntries(rows.map(({ route, kb }) => [route, kb])), null, 2)}\n`
    );
  }
  const recorded = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
  const problems = rows.flatMap((row) =>
    findProblems(row, recorded[row.route]).map(
      (problem) => `${row.route} ${problem}`
    )
  );
  for (const { route, kb, shift } of rows)
    console.log(
      `${route.padEnd(24)} ${String(kb).padStart(6)} KB   shift ${shift.toFixed(3)}`
    );
  for (const [route, reason] of Object.entries(SKIPPED))
    console.log(`${route.padEnd(24)} skipped: ${reason}`);
  for (const problem of problems)
    console.log(`::error title=Page load::${problem}`);
  if (problems.length > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
