#!/usr/bin/env node
/* global document, getComputedStyle, innerHeight, HTMLInputElement -- measureSmells runs in the page via page.evaluate */
/**
 * Mobile width ladder (skill: labs-mobile-ux).
 *
 * Screenshots routes at a fixed ladder of widths, joins each route's frames into one contact sheet,
 * and prints measured layout smells. Breakpoints are where you wrote CSS; the ugly layouts live
 * between them (Darbuka looked right at 390 and 768 and wrong at 360 and 700).
 *
 *   npm run mobile:ladder -- /drums/ /palette/
 *   npm run mobile:ladder -- /drums/ --widths 360,700 --full --base https://labs.tiffzhang.com
 *
 * Needs a dev server on this checkout's port (`npm run dev`) unless --base points elsewhere.
 * Smells are hints for a human or agent eye, not a gate: read every contact sheet.
 */
import { chromium } from '@playwright/test';
import { transformSync } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveDevServerPort } from './labs-dev-port.mjs';

const DEFAULT_WIDTHS = [360, 390, 430, 550, 700, 820, 1024];
const HEIGHT = 800;

/** The phone floor's polish rules, so the ladder and the test never disagree. */
const POLISH_SOURCE = fileURLToPath(
  new URL('../e2e/helpers/polishHeuristic.ts', import.meta.url)
);
const polishInPage = `(() => {
  ${transformSync(fs.readFileSync(POLISH_SOURCE, 'utf8'), { loader: 'ts', format: 'cjs' }).code.replace(/module\.exports = .*;/, '')}
  return runPolishHeuristicInBrowser();
})()`;

function parseArgs(argv) {
  const opts = {
    routes: [],
    widths: DEFAULT_WIDTHS,
    full: false,
    out: 'test-results/mobile-ladder',
    base: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--widths') opts.widths = argv[++i].split(',').map(Number);
    else if (arg === '--full') opts.full = true;
    else if (arg === '--out') opts.out = argv[++i];
    else if (arg === '--base') opts.base = argv[++i];
    else opts.routes.push(arg);
  }
  if (opts.routes.length === 0) {
    console.error(
      'usage: npm run mobile:ladder -- <route> [...] [--widths 360,700] [--full] [--base URL]'
    );
    process.exit(2);
  }
  opts.base ??= `http://localhost:${resolveDevServerPort(process.cwd())}`;
  return opts;
}

/** Runs in the page. Self-contained: no closure imports. */
function measureSmells() {
  const vw = document.documentElement.clientWidth;
  const smells = [];
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return (
      r.width > 2 &&
      r.height > 2 &&
      cs.visibility !== 'hidden' &&
      r.bottom > 0 &&
      r.top < innerHeight * 3
    );
  };
  const name = (el) =>
    (el.getAttribute('aria-label') || el.textContent || '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 30) ||
    `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`;
  const controls = [
    ...document.querySelectorAll(
      'button, a[href], input, select, textarea, [role="button"], [role="tab"]'
    ),
  ].filter(visible);

  if (document.documentElement.scrollWidth > vw + 1) {
    smells.push(
      `page scrolls sideways (${document.documentElement.scrollWidth}px wide)`
    );
  }

  for (const el of controls) {
    const r = el.getBoundingClientRect();
    if ((r.left < vw - 1 && r.right > vw + 1) || (r.right > 1 && r.left < -1)) {
      smells.push(`control cut off at the edge: "${name(el)}"`);
    }
  }

  // Ragged toolbars. A toolbar here is any flex/grid box under 300px tall holding 3+ controls laid
  // out side by side somewhere (a row of 2+). Vertical lists, one control per row, are skipped.
  // Flags a wrapped row holding one control, and a wrapped row that starts past 40% of the box
  // width (controls stranded on the right edge, as Darbuka's metronome and settings were at 700px).
  for (const box of document.querySelectorAll('body *')) {
    const display = getComputedStyle(box).display;
    if (!display.includes('flex') && !display.includes('grid')) continue;
    const boxRect = box.getBoundingClientRect();
    if (boxRect.height > 300 || boxRect.width < vw * 0.5 || !visible(box))
      continue;
    const items = controls.filter((el) => box.contains(el));
    if (items.length < 3) continue;
    // A row is every control whose vertical span overlaps the row's span, so a stepper's stacked
    // up/down arrows join the field they flank instead of reading as rows of their own.
    const ordered = [];
    let span = null;
    for (const el of [...items].sort(
      (a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top
    )) {
      const r = el.getBoundingClientRect();
      if (span && r.top < span.bottom - 2) {
        ordered[ordered.length - 1].push(el);
        span.bottom = Math.max(span.bottom, r.bottom);
      } else {
        ordered.push([el]);
        span = { bottom: r.bottom };
      }
    }
    if (ordered.length < 2 || !ordered.some((row) => row.length >= 2)) continue;
    ordered.forEach((row, index) => {
      if (index === 0) return;
      const left =
        Math.min(...row.map((el) => el.getBoundingClientRect().left)) -
        boxRect.left;
      // A text box fills its row by design.
      if (row.length === 1 && row[0].tagName === 'TEXTAREA') return;
      if (row.length === 1)
        smells.push(`lone control wrapped to its own row: "${name(row[0])}"`);
      else if (left > boxRect.width * 0.4) {
        smells.push(
          `row stranded on the right: ${row.map((el) => `"${name(el)}"`).join(', ')}`
        );
      }
    });
  }

  if (vw < 640) {
    const firstLeft = Math.min(
      ...controls
        .map((el) => el.getBoundingClientRect().left)
        .filter((x) => x >= 0)
    );
    if (firstLeft > 24)
      smells.push(
        `no control sits within 24px of the left edge (nearest ${Math.round(firstLeft)}px): stacked gutters?`
      );
    const tiny = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.children.length || !el.textContent?.trim() || !visible(el))
        continue;
      // Icon-font ligatures ("arrow_drop_up") are glyphs, not text.
      if (
        el.closest(
          '.material-symbols-outlined, .material-icons, [class*="material-symbols"]'
        )
      )
        continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size < 12)
        tiny.push(
          `"${el.textContent.trim().slice(0, 16)}" ${size.toFixed(1)}px`
        );
    }
    if (tiny.length)
      smells.push(
        `text under 12px: ${tiny.slice(0, 5).join(', ')}${tiny.length > 5 ? ` (+${tiny.length - 5})` : ''}`
      );
  }

  // Weight: how much a phone's first screen asks of the eye (docs/RESPONSIVE_DESIGN.md § Rank first,
  // then lay out). Budgets, not laws.
  if (vw < 640) {
    const styleOf = (el) => getComputedStyle(el);
    const bars = [...document.querySelectorAll('body *')].filter((el) => {
      const r = el.getBoundingClientRect();
      return (
        /^(sticky|fixed)$/.test(styleOf(el).position) &&
        visible(el) &&
        r.width > vw * 0.8 &&
        r.height < innerHeight * 0.6 &&
        controls.some((control) => el.contains(control))
      );
    });
    const outer = bars.filter(
      (bar) => !bars.some((other) => other !== bar && other.contains(bar))
    );
    for (const bar of outer) {
      const inside = controls.filter((control) => bar.contains(control));
      const label = `bar with "${name(inside[0])}"`;
      const height = Math.round(bar.getBoundingClientRect().height);
      if (height > 120) smells.push(`${label} is ${height}px tall`);
      if (inside.length > 9)
        smells.push(`${label} holds ${inside.length} controls`);
      const sizes = new Set();
      for (const el of bar.querySelectorAll('*')) {
        const words = [...el.childNodes].some(
          (node) => node.nodeType === 3 && /\w/.test(node.textContent)
        );
        if (words && visible(el) && !el.closest('[class*="material-symbols"]'))
          sizes.add(Math.round(parseFloat(styleOf(el).fontSize)));
      }
      if (sizes.size > 3)
        smells.push(
          `${label} uses ${sizes.size} text sizes: ${[...sizes].sort((a, b) => b - a).join(', ')}px`
        );
    }
  }

  for (const el of controls) {
    if (el.closest('label, [data-labs-allow-small-touch-target]')) continue;
    if (el instanceof HTMLInputElement && el.type === 'range') continue;
    const r = el.getBoundingClientRect();
    if (vw < 900 && (r.width < 23.5 || r.height < 23.5))
      smells.push(`touch target under 24px: "${name(el)}"`);
  }
  return [...new Set(smells)];
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(opts.out, { recursive: true });
  const browser = await chromium.launch();
  let total = 0;

  for (const route of opts.routes) {
    const slug =
      route.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'home';
    const frames = [];
    console.log(`\n${route}`);
    for (const width of opts.widths) {
      const touch = width < 900;
      const context = await browser.newContext({
        viewport: { width, height: HEIGHT },
        hasTouch: touch,
        isMobile: touch,
      });
      const page = await context.newPage();
      await page.goto(new URL(route, opts.base).toString(), {
        timeout: 120_000,
      });
      await page
        .waitForLoadState('networkidle', { timeout: 10_000 })
        .catch(() => {});
      await page.waitForTimeout(1_000);
      const smells = await page.evaluate(measureSmells);
      const faults = Map.groupBy(
        await page.evaluate(polishInPage),
        ({ rule, detail }) => `${rule}: ${detail}`
      );
      for (const [fault, [first, ...more]] of faults) {
        smells.push(
          `${fault}, ${first.control}${more.length ? ` (+${more.length})` : ''}`
        );
      }
      total += smells.length;
      console.log(`  ${width}px: ${smells.length ? '' : 'no measured smells'}`);
      for (const smell of smells) console.log(`    - ${smell}`);
      const file = path.resolve(opts.out, `${slug}-${width}.png`);
      await page.screenshot({ path: file, fullPage: opts.full });
      frames.push({ width, file });
      await context.close();
    }

    // Contact sheets: widths side by side at one scale, so in-between widths are judged in one
    // glance. Phones and tablets get separate sheets, each fitted to ~1500px: all seven widths in
    // one image shrink every frame past legibility.
    const groups = [
      ['phone', frames.filter((f) => f.width < 600)],
      ['tablet', frames.filter((f) => f.width >= 600)],
    ];
    for (const [group, members] of groups) {
      if (members.length === 0) continue;
      const scale = Math.min(
        1,
        1500 / members.reduce((sum, { width }) => sum + width + 16, 0)
      );
      const sheetWidth = members.reduce(
        (sum, { width }) => sum + Math.round(width * scale) + 12,
        24
      );
      const sheet = await browser.newPage({
        viewport: { width: sheetWidth, height: 900 },
      });
      const cells = members
        .map(({ width, file }) => {
          const src = `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
          return `<figure style="margin:0"><figcaption>${width}px</figcaption><img src="${src}" style="width:${Math.round(width * scale)}px;display:block"></figure>`;
        })
        .join('');
      await sheet.setContent(
        `<body style="margin:0;padding:12px;font:13px system-ui;background:#ddd"><div style="display:flex;gap:12px;align-items:flex-start">${cells}</div></body>`
      );
      const sheetFile = path.resolve(opts.out, `${slug}-${group}.png`);
      await sheet.screenshot({ path: sheetFile, fullPage: true });
      await sheet.close();
      console.log(`  ${group} sheet: ${sheetFile}`);
    }
  }

  await browser.close();
  console.log(
    `\n${total} measured smell(s). Now look at every contact sheet: measurements miss what an eye sees.`
  );
}

await main();
