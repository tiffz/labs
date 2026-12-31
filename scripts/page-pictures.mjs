#!/usr/bin/env node
/* global window, document, createImageBitmap, OffscreenCanvas -- in functions the browser runs */
/**
 * Before-and-after pictures of the pages a branch changes.
 *
 *   npm run pictures                             pages of the apps this branch changed
 *   npm run pictures -- cats /words/?song=1      these pages (an app, a page id, or a path)
 *   node scripts/page-pictures.mjs --taken <dir> --base <ref>
 *                                                CI: "after" was saved by the visual suite
 *
 * "Before" is the commit the branch started from, drawn by the same browser on the same machine. The
 * reference pictures are no good for it: they may sit up to 1% away from the page, some since April.
 * They only save time, since a page that still matches its own needs no "before".
 */
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { chromium } from '@playwright/test';
import {
  appsTouched,
  changedAreas,
  cropFor,
  PICTURES_DIR,
  withoutMovement,
} from './pagePictures.mjs';

const REFERENCES = 'e2e/visual/apps.visual.spec.ts-snapshots';
const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : args.splice(i, 2)[1];
};
const taken = option('--taken');
const baseRef = option('--base') ?? 'origin/main';
const git = (...a) =>
  execFileSync('git', a, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  }).trim();
const base = git('merge-base', baseRef, 'HEAD');
const work = mkdtempSync(path.join(tmpdir(), 'labs-pictures-'));
const pngs = (dir) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.png'))
        .sort()
    : [];

function freePort() {
  return new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** Run the visual suite as a camera. A page that fails leaves no picture; the caller sees the gap. */
async function photograph(dir, pages, { serveDir, takes = 1 } = {}) {
  spawnSync(
    'npx',
    [
      'playwright',
      'test',
      '--project=visual',
      'e2e/visual/apps.visual.spec.ts',
      '--reporter=line',
      `--repeat-each=${takes}`,
      `--output=${path.join(work, 'results')}`,
    ],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        LABS_PICTURES_DIR: dir,
        LABS_PICTURES_PAGES: JSON.stringify(pages),
        ...(serveDir
          ? {
              LABS_PICTURES_SERVE: serveDir,
              LABS_E2E_PORT: String(await freePort()),
            }
          : {}),
      },
    }
  );
}

/** A copy of the starting commit that Vite can serve. */
function checkOutBase() {
  const dir = path.join(work, 'base');
  mkdirSync(dir);
  const archive = path.join(work, 'base.tar');
  git('archive', '--output', archive, base);
  execFileSync('tar', ['-xf', archive, '-C', dir]);
  const samePackages =
    spawnSync('git', ['diff', '--quiet', base, '--', 'package-lock.json'])
      .status === 0;
  if (samePackages)
    symlinkSync(path.resolve('node_modules'), path.join(dir, 'node_modules'));
  else
    execFileSync(
      'npm',
      ['ci', '--no-audit', '--no-fund', '--prefer-offline', '--ignore-scripts'],
      { cwd: dir, stdio: 'inherit' }
    );
  // The /ui/ page shows how many screenshot tests failed last; both sides must read the same number.
  if (existsSync('test-results'))
    symlinkSync(path.resolve('test-results'), path.join(dir, 'test-results'));
  // The packages sit outside this folder, and two servers must not share one package cache.
  writeFileSync(
    path.join(dir, 'pictures.vite.config.ts'),
    `import { mergeConfig } from 'vite';
import config from './vite.config';
export default async (env) =>
  mergeConfig(typeof config === 'function' ? await config(env) : config, {
    cacheDir: ${JSON.stringify(path.join(work, 'vite-cache'))},
    server: { fs: { strict: false } },
  });
`
  );
  return dir;
}

const dataUrl = (file) =>
  `data:image/png;base64,${readFileSync(file).toString('base64')}`;

function sheet({ beforeUrl, afterUrl, beforeLabel, size, crop, areas }) {
  const boxes = areas
    .map(
      (a) =>
        `<i style="left:${a.x - 4}px;top:${a.y - crop.top - 4}px;width:${a.width + 8}px;height:${a.height + 8}px"></i>`
    )
    .join('');
  const pane = (label, url) =>
    `<section><h1>${label}</h1><div style="width:${size.width}px;height:${crop.height}px"><img src="${url}" style="top:${-crop.top}px">${boxes}</div></section>`;
  return `<style>
    body{margin:0;padding:12px;display:inline-flex;gap:16px;flex-direction:${size.width > 800 ? 'column' : 'row'};background:#e8e8e8;font:600 15px Arial,sans-serif;color:#111}
    h1{font:inherit;margin:0 0 8px}div{position:relative;overflow:hidden;background:#fff}
    img{position:absolute;left:0}i{position:absolute;border:2px solid #ff2d78;border-radius:4px;box-sizing:border-box}
  </style>${beforeUrl ? pane(beforeLabel, beforeUrl) : ''}${pane(beforeUrl ? 'AFTER' : 'NEW PAGE', afterUrl)}`;
}

async function main() {
  const browserPage = async (browser) => {
    const page = await browser.newPage({
      viewport: { width: 1400, height: 900 },
    });
    await page.addScriptTag({
      content: `window.changedAreas = ${changedAreas.toString()}`,
    });
    return page;
  };
  const compare = (page, a, b) =>
    page.evaluate(
      async ([one, two]) => {
        const read = async (url) => {
          const bitmap = await createImageBitmap(
            await (await fetch(url)).blob()
          );
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(bitmap, 0, 0);
          return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        };
        const [x, y] = [await read(one), await read(two)];
        return {
          areas: window.changedAreas(x, y),
          size: {
            width: Math.max(x.width, y.width),
            height: Math.max(x.height, y.height),
          },
        };
      },
      [dataUrl(a), dataUrl(b)]
    );

  let after = taken;
  if (!after) {
    let pages = args;
    if (pages.length === 0) {
      const { apps, shared } = appsTouched(
        git('diff', '--no-renames', '--name-only', base).split('\n').filter(Boolean)
      );
      if (shared)
        console.log(
          'Shared code changed too, and any app may show it. Name pages to see more: npm run pictures -- cats words'
        );
      pages = apps.map((app) => `app:${app}`);
    }
    if (pages.length === 0) {
      console.log('No app changed. Name a page: npm run pictures -- cats');
      return;
    }
    // An app's name picks its pages, whether or not one of them has that id.
    pages = pages.flatMap((p) =>
      p.startsWith('/') || p.includes(':') ? [p] : [p, `app:${p}`]
    );
    after = path.join(work, 'after');
    await photograph(after, pages);
  }
  const names = pngs(after);
  if (names.length === 0) {
    console.error(
      'page-pictures: no page could be pictured. Is the name right, and does the page open?'
    );
    if (!taken) process.exitCode = 1;
    return;
  }

  const browser = await chromium.launch();
  const page = await browserPage(browser);
  const reference = (name) => path.join(REFERENCES, name);
  let suspects = names;
  if (taken) {
    suspects = [];
    for (const name of names) {
      const same =
        existsSync(reference(name)) &&
        (await compare(page, reference(name), path.join(after, name))).areas
          .length === 0;
      if (!same) suspects.push(name);
    }
    console.log(
      `page-pictures: ${names.length} pages, ${suspects.length} differ from their reference picture${suspects.length ? `: ${suspects.map((n) => n.slice(0, -4)).join(', ')}` : ''}`
    );
  }

  const before = path.join(work, 'before');
  const afterAgain = path.join(work, 'after-again');
  // A path keeps its query string only as it was typed, so ask for it that way.
  const typed = args.filter((a) => a.startsWith('/'));
  const ask = (files) => [...files.map((n) => n.slice(0, -4)), ...typed];
  const beforeOf = (name) =>
    existsSync(path.join(before, name))
      ? path.join(before, name)
      : taken && existsSync(reference(name))
        ? reference(name)
        : null;
  /** What differs, less what differs between two pictures of the same code. */
  const difference = async (name) => {
    const [one, two] = [
      beforeOf(name) ?? path.join(after, name),
      path.join(after, name),
    ];
    const { areas: changed, size } = await compare(page, one, two);
    let areas = changed;
    for (const [first, again] of [
      [path.join(before, name), path.join(before, 'take-1', name)],
      [two, path.join(afterAgain, name)],
    ])
      if (areas.length > 0 && existsSync(first) && existsSync(again))
        areas = withoutMovement(
          areas,
          (await compare(page, first, again)).areas
        );
    return { areas, size, moves: changed.length - areas.length };
  };
  const differing = async (files) => {
    const out = [];
    for (const name of files)
      if (!beforeOf(name) || (await difference(name)).areas.length > 0)
        out.push(name);
    return out;
  };
  if (suspects.length > 0) {
    await photograph(before, ask(suspects), {
      serveDir: checkOutBase(),
      takes: 2,
    });
    suspects = await differing(suspects);
  }
  // Few pages get this far, so a second look at the new code costs little.
  if (suspects.length > 0) {
    await photograph(afterAgain, ask(suspects));
    suspects = await differing(suspects);
  }

  rmSync(PICTURES_DIR, { recursive: true, force: true });
  mkdirSync(PICTURES_DIR, { recursive: true });
  const pages = [];
  for (const name of suspects) {
    const drawn = existsSync(path.join(before, name));
    const beforeFile = beforeOf(name);
    const afterFile = path.join(after, name);
    const { areas, size, moves } = await difference(name);
    if (moves > 0)
      console.log(
        `page-pictures: ${name.slice(0, -4)} moves by itself; ${moves} spot(s) left out`
      );
    const crop =
      areas.length > 0
        ? cropFor(areas, size.height)
        : {
            top: 0,
            height: Math.min(1400, size.height),
            cut: size.height > 1400,
          };
    await page.setContent(
      sheet({
        beforeUrl: beforeFile && dataUrl(beforeFile),
        afterUrl: dataUrl(afterFile),
        beforeLabel: drawn
          ? 'BEFORE'
          : 'BEFORE (old reference picture: the starting code did not draw)',
        size,
        crop,
        areas,
      })
    );
    await page.waitForFunction(() =>
      [...document.images].every((i) => i.complete && i.naturalWidth > 0)
    );
    await page
      .locator('body')
      .screenshot({ path: path.join(PICTURES_DIR, name) });
    pages.push({ name: name.slice(0, -4), file: name, cut: crop.cut });
  }
  await browser.close();
  writeFileSync(
    path.join(PICTURES_DIR, 'pictures.json'),
    `${JSON.stringify({ pages }, null, 2)}\n`
  );
  console.log(
    pages.length === 0
      ? `page-pictures: ${names.length} looked at, none looks different.`
      : `page-pictures: ${pages.length} of ${names.length} look different:\n${pages.map((p) => `  ${path.resolve(PICTURES_DIR, p.file)}`).join('\n')}`
  );
}

try {
  await main();
} finally {
  rmSync(work, { recursive: true, force: true });
}
