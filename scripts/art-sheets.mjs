#!/usr/bin/env node
/* global document -- code inside page.evaluate runs in the browser */
/**
 * Photographs Cat Clicker's generated furniture for an art review (skill `labs-art-review`).
 *
 *   node scripts/art-sheets.mjs <folder> <kind> [firstSeed] [--plant]
 *
 * Needs the dev server. Writes numbered sheets plus `index.txt`, which says what each number is and
 * links to it in the lab. `--plant` spoils four things, to prove a reviewer can see; the answers go
 * to `<folder>-answers.txt`, outside the folder the reviewer is given.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { resolveDevServerPort } from './labs-dev-port.mjs';

const args = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const plant = process.argv.includes('--plant');
const KINDS = ['box', 'bowl', 'catnip pot', 'slow feeder', 'treat dispenser', 'cat tree', 'bed', 'window perch'];
const [folder, kind = 'box', first = '1'] = args;
if (!folder || !KINDS.includes(kind)) {
  console.error(`usage: art-sheets.mjs <folder> <kind> [firstSeed] [--plant], where <kind> is one of ${KINDS.join(', ')}`);
  process.exit(1);
}
const seed = Number(first);
const base = process.env.LABS_ART_URL ?? `http://localhost:${resolveDevServerPort(process.cwd())}`;

const SHEETS = [
  ['extremes', { view: 'extremes' }],
  ['pairs', { view: 'pairs' }],
  ['closest', { view: 'closest' }],
  ['random-a', { view: 'random', seed }],
  ['random-b', { view: 'random', seed: seed + 1 }],
  ['random-phone', { view: 'random', seed: seed + 2, zoom: 'phone', count: 200 }],
  ['random-wall', { view: 'random', seed: seed + 3, backdrop: 'wall' }],
  ['room-a', { view: 'room', seed, count: 12 }],
  ['room-b', { view: 'room', seed: seed + 1, count: 12 }],
  ['room-c', { view: 'room', seed: seed + 2, count: 12 }],
];

mkdirSync(folder, { recursive: true });
const browser = await chromium.launch();
const index = [];
const answers = [];

for (const [name, options] of SHEETS) {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 1.5 });
  const query = new URLSearchParams(Object.entries({ kind, try: 'things', ...options }).map(([k, v]) => [k, `${v}`]));
  await page.goto(`${base}/cats/overhaul/?artlab&${query}`);
  const summary = await page.getByTestId('artlab-summary').innerText();
  const room = options.view === 'room';
  // The tool page around the sheet is not part of the review, and rule names would give hints.
  await page.addStyleTag({
    content: `.artlab{position:static;display:block;padding:0}.artlab header,.artlab-builder,.labs-local-dev-badge{display:none}
      body,html{overflow:visible!important;height:auto!important}.artlab-sheet{counter-reset:n;width:1452px}
      .artlab-sheet span{display:none}.artlab-sheet li::after{counter-increment:n;content:counter(n);font-size:11px;color:#7a5c48}`,
  });
  if (plant && name === 'random-a')
    answers.push(
      ...(await page.evaluate(() => {
        const things = [...document.querySelectorAll('.artlab-sheet li')];
        const planted = [];
        const spoil = (n, what, change) => {
          change(things[n - 1].querySelector('svg'));
          planted.push(`${n}: ${what}`);
        };
        const paint = (svg, from, to) =>
          svg.querySelectorAll('stop').forEach((stop, i) => stop.setAttribute('stop-color', i % 2 ? to : from));
        spoil(7, 'nearly the floor colour', (svg) => paint(svg, '#efd8bc', '#e6caa8'));
        spoil(19, 'purple', (svg) => paint(svg, '#a98fd0', '#8f74bb'));
        spoil(33, 'leans over', (svg) => (svg.style.transform = 'rotate(9deg)'));
        spoil(48, 'has a side face, so two views at once', (svg) => {
          const [x, y, w, h] = svg.getAttribute('viewBox').split(' ').map(Number);
          const side = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          side.setAttribute('d', `M${x + w} ${y + h} l14 -10 V${y - 10} L${x + w} ${y}Z`);
          side.setAttribute('fill', '#8f5f38');
          svg.append(side);
        });
        return planted;
      }))
    );
  const names = await page.locator(room ? '.artlab-in-room' : '.artlab-sheet button').evaluateAll((all) =>
    all.map((el) => el.getAttribute('aria-label'))
  );
  if (names.length === 0) throw new Error(`${name}: nothing on the sheet`);
  await page.locator(room ? '.artlab-room' : '.artlab-sheet').screenshot({ path: path.join(folder, `${name}.png`) });
  index.push(`## ${name}.png (${base}/cats/overhaul/?artlab&${query})`, ...names.map((what, i) => `${i + 1}. ${what}`), '');
  console.log(`${name}: ${summary}`);
  await page.close();
}
await browser.close();
writeFileSync(path.join(folder, 'index.txt'), index.join('\n'));
if (plant) writeFileSync(`${folder.replace(/\/$/, '')}-answers.txt`, answers.join('\n'));
