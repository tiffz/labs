#!/usr/bin/env node
/* global window, document, HTMLMediaElement, createImageBitmap, OffscreenCanvas -- in functions the browser runs */
/**
 * Look at a screen the way a person does, before you call it done: a picture at each width, menus and panels
 * open, one of each kind of button pressed (tapped below 900px, clicked above), and a list of the faults a
 * script can measure. It says what it had no time for. It never presses links, fields, checkboxes or sliders.
 *
 *   npm run look -- /words/ "/drums/?rhythm=D-T-"      at 390, 768 and 1440px
 *   npm run look -- ~/drafts/a.html ~/drafts/b.html    pages in files, which need no server
 *   npm run look -- "a.html#wrong"                     a page that opens at that moment, if it reads location.hash
 *   npm run look -- /words/ --widths 360,700,750x342   a width, or a width x height
 *   npm run look -- /words/ --seconds 90               press for so long at each width. 40 leaves much of a big app
 *   npm run look -- /words/ --press "More for Verse"   press this first, then look (repeat it for a path)
 *   npm run look -- /words/ --full --out ~/shots       picture the whole page, not its first screen, and put the sheets there
 *   npm run look -- /words/ --base https://labs.tiffzhang.com
 *
 * It is a tool, not a gate: it exits 0 when it finds faults, and 1 only when it could not look. It gives up on a
 * page after four times those seconds, since it holds this Mac's one lock.
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { waitForAppOnLoad } from '../e2e/helpers/appReady';
import { runAxeAudit } from '../e2e/helpers/axeAudit';
import { runClippedControlHeuristicInBrowser } from '../e2e/helpers/clippedControlHeuristic';
import { enterEncoreApp } from '../e2e/helpers/enterEncoreApp';
import { installHeardSoundsProbe } from '../e2e/helpers/heardSounds';
import { runHorizontalScrollHeuristicInBrowser } from '../e2e/helpers/horizontalScrollHeuristic';
import { installLook } from '../e2e/helpers/lookInPage';
import { runPolishHeuristicInBrowser } from '../e2e/helpers/polishHeuristic';
import { seedRandomInBrowser } from '../e2e/helpers/seededRandom';
import { runTouchTargetHeuristicInBrowser } from '../e2e/helpers/touchTargetHeuristic';
import { isBlockedExternalUrl } from '../e2e/labsTest';
import { resolveDevServerPort } from './labs-dev-port.mjs';

const MOST_LISTED = 45;
/** Signing in, leaving and deleting are not for a script to try. A reset has nothing to do yet. */
const LEAVE_ALONE = /\b(sign|log) ?(in|up|out)\b|\b(delete|remove|erase|clear|discard|reset|google|spotify|drive|connect|back|home)\b/i;
/** Worst first. Things under one lid share a line; from `cut-off` on, things built alike do; from `arrow-not-shared` on, a whole page does. */
const RULES = ['no-answer', 'console-error', 'does-nothing', 'cannot-press', 'off-screen', 'covers', 'page-jumps', 'sideways-scroll', 'cut-off', 'sticks-out', 'number-cut-off',
  'stray-scroll', 'out-of-line', 'uneven-row', 'uneven-edge', 'arrow-off-centre', 'arrow-touches-text', 'ragged-row', 'heavy-bar', 'wide-gutter',
  'box-in-box', 'said-twice', 'color-contrast', 'small-target', 'arrow-not-shared', 'wrong-font', 'small-text'];

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    widths: { type: 'string', default: '390,768,1440' },
    seconds: { type: 'string', default: '40' },
    press: { type: 'string', multiple: true, default: [] },
    full: { type: 'boolean' },
    base: { type: 'string' },
    out: { type: 'string' },
  },
});
if (!positionals.length) throw new Error('Name a route or an .html file: npm run look -- /words/');
/** npm runs this in the repo, wherever it was typed. */
const typed = (file) => path.resolve(process.env.INIT_CWD ?? '.', file);
const OUT = options.out ? typed(options.out) : path.resolve('.cache/look');
const SECONDS = Number(options.seconds) || 40;
const names = new Set();
const targets = positionals.map((given, i) => {
  const [address, hash = ''] = given.split(/(?=#)/);
  const file = address.startsWith('file:') ? fileURLToPath(address) : typed(address);
  const found = address.endsWith('.html') && fs.existsSync(file);
  // Its name stands in the list and names its sheets, so it has to be short and its own.
  const name = found ? (file.split(path.sep).slice(-2).join('/') + hash).slice(-60) : given.slice(0, 60);
  const page = names.has(name) ? `${name} (${i + 1})` : name;
  names.add(page);
  return { page, url: found ? pathToFileURL(file).href + hash : given };
});

const started = Date.now();
let { base } = options;
if (!base && targets.some(({ url }) => !/^\w+:/.test(url))) {
  const root = process.cwd();
  base = `http://127.0.0.1:${resolveDevServerPort(root, {})}`;
  // Another checkout may hold the port, so ask for a file that only this one has.
  if (!(await fetch(`${base}/@fs${encodeURI(root)}/package.json`, { signal: AbortSignal.timeout(9000) }).then((r) => r.ok, () => false))) {
    const { createServer } = await import('vite');
    const port = resolveDevServerPort(root);
    const server = await createServer({ server: { port, open: false }, logLevel: 'error' });
    await server.listen();
    base = `http://127.0.0.1:${port}`;
  }
}
const browser = await chromium.launch({ args: ['--disable-audio-output', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
fs.mkdirSync(OUT, { recursive: true });

const desk = await browser.newPage();
/** Whether two pictures look the same. Drawn twice, an edge may differ by a shade that no eye sees. */
const samePicture = async (...pictures) =>
  pictures[0] === pictures[1] ||
  desk.evaluate(async (pngs) => {
    const [a, b] = await Promise.all(
      pngs.map(async (png) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const paper = new OffscreenCanvas(image.width, image.height).getContext('2d');
        paper.drawImage(image, 0, 0);
        return paper.getImageData(0, 0, image.width, image.height).data;
      })
    );
    return a.length === b.length && a.every((shade, i) => Math.abs(shade - b[i]) < 8);
  }, pictures);

const blocked = new Set();
/** Every fault, state and miss of one page at one size. */
async function lookAt(target, size) {
  const [width, height = width < 900 ? 844 : 900] = size.split('x').map(Number);
  const touch = width < 900;
  const url = new URL(target.url, base).href;
  const { origin } = new URL(url);
  const context = await browser.newContext({ baseURL: base, viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce', bypassCSP: true, serviceWorkers: 'block' });
  await context.route((to) => isBlockedExternalUrl(to.href) && to.origin !== origin, (route) => {
    blocked.add(new URL(route.request().url()).host);
    return route.abort('blockedbyclient');
  });
  // The dev server has tools that start test runs and write files.
  await context.route(/\/__(debug|regression)/, (route) => route.fulfill({ status: 204 }));
  // On a live site a press may ask for things, never send them.
  if (isBlockedExternalUrl(url)) await context.route('**', (route) => (/GET|HEAD|OPTIONS/.test(route.request().method()) ? route.fallback() : route.abort('blockedbyclient')));
  await context.addInitScript('globalThis.__name = (f) => f');
  await context.addInitScript(seedRandomInBrowser);
  await context.addInitScript(installLook);
  await context.addInitScript(() => {
    // Copying succeeds, and copies nothing: the clipboard belongs to the person at this Mac. No crash report goes out either.
    navigator.sendBeacon = () => true;
    if (navigator.clipboard) navigator.clipboard.writeText = navigator.clipboard.write = async () => {};
    // The probe below hears notes, not files. A file goes on, as two notes that lie apart do.
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function () {
      window.__heardSounds.push({ heard: 0 }, { heard: 1 });
      return play.call(this);
    };
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = `.labs-local-dev-badge { display: none }
        *, ::before, ::after { transition-duration: 1ms !important; animation-duration: 1ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; caret-color: transparent !important }`;
      document.head.append(style);
    });
  });
  const page = waitForAppOnLoad(await context.newPage());
  await installHeardSoundsProbe(page);
  const cdp = await context.newCDPSession(page);
  const look = (what, ...given) => page.evaluate(([name, rest]) => window.__labsLook[name](...rest), [what, given]);

  const [faults, states, tried, missed, left, idle, met] = [[], [], [], [], [], [], new Set()];
  let here = 'page';
  const report = (rule, name, box, detail) => {
    const key = `${rule} ${name}`.replace(/\d+/g, '#');
    // Of a panel that hangs off the screen, each part is cut off too. Once is enough.
    const told = rule === 'cut-off' && faults.some((f) => f.rule === 'off-screen' && f.state === here);
    if (!met.has(key) && !told) faults.push({ page: target.page, size, state: here, rule, name, box, detail });
    met.add(key);
  };
  let effects = 0;
  let waiting = 0;
  page.on('popup', (popup) => (effects++, popup.close()));
  // "Leave site?" comes up when we reload, and no would keep us there.
  page.on('dialog', (dialog) => (effects++, dialog.type() === 'beforeunload' ? dialog.accept() : dialog.dismiss()));
  for (const event of ['download', 'filechooser']) page.on(event, () => effects++);
  page.on('request', () => waiting++);
  for (const event of ['requestfinished', 'requestfailed']) page.on(event, () => waiting--);
  page.on('pageerror', (error) => report('console-error', error.message.split('\n')[0].slice(0, 140), null, 'uncaught'));
  page.on('console', (message) => {
    // What we blocked, and a style library's advice for servers, which we do not have.
    if (message.type() === 'error' && !/ERR_BLOCKED_BY_CLIENT|ERR_FAILED|server-side rendering/.test(message.text())) report('console-error', message.text().split('\n')[0].slice(0, 140), null, 'logged');
  });

  const settle = async () => {
    for (let last, now, tries = 0; tries < 25 && (now = await look('layout')) !== last; tries++, last = now) await page.waitForTimeout(120);
  };
  let loads = 0;
  const open = async () => {
    loads++;
    await page.mouse.move(0, 0);
    await page.goto('about:blank', { waitUntil: 'load' });
    // A file has no origin, yet it saves.
    await cdp.send('Storage.clearDataForOrigin', { origin: origin === 'null' ? 'file://' : origin, storageTypes: 'all' });
    if (/\/encore\/.*#/.test(url)) await enterEncoreApp(page);
    const answer = await page.goto(url);
    if (answer && !answer.ok()) throw new Error(`it answered ${answer.status()}`);
    // The dev server answers a path it does not know with the home page.
    if (origin !== 'null' && new URL(page.url()).pathname !== '/' && (await page.title()) === 'Tiff Zhang Labs') throw new Error('there is no such page or file');
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await page.waitForFunction(() => document.fonts.status === 'loaded' && !document.documentElement.classList.contains('icons-pending'), null, { timeout: 5000, polling: 100 }).catch(() => {});
    await settle();
    for (const name of options.press) await page.getByRole('button', { name }).first().click({ timeout: 5000 }).then(settle);
  };

  /** Picture what is on screen, then measure it. */
  const capture = async (name, opened, from = opened?.box) => {
    here = name;
    const boxes = opened ? [opened.box, from] : [[0, 0, width, height]];
    const [x, y] = [width, height].map((most, k) => Math.min(most - 40, Math.max(0, Math.min(...boxes.map((b) => b[k])) - 24)));
    const [right, bottom] = [width, height].map((most, k) => Math.min(most, Math.max(...boxes.map((b) => b[k] + b[k + 2])) + 24));
    const clip = { x, y, width: Math.max(40, right - x), height: Math.max(40, bottom - y) };
    states.push({ ...clip, name, png: await page.screenshot(opened ? { clip } : { fullPage: true }) });
    if (opened?.past > 1) report('off-screen', opened.name, opened.box, `${opened.past}px of it is off the screen`);

    const rootSelector = opened ? '[data-labs-look]' : 'body';
    for (const f of await look('faults', rootSelector)) report(f.rule, f.name, f.box, f.detail);
    for (const f of await page.evaluate(runPolishHeuristicInBrowser, rootSelector)) report(f.rule, f.control, f.box, f.detail);
    const ask = async (helper) => (await page.evaluate(helper, { rootSelector })).details ?? {};
    const { widestChild: widest, overflowPx } = opened ? {} : await ask(runHorizontalScrollHeuristicInBrowser);
    if (overflowPx) report('sideways-scroll', widest ? `${widest.tag}.${widest.className.split(' ')[0]}` : 'the page', null, `${overflowPx}px too wide`);
    for (const o of (await ask(runClippedControlHeuristicInBrowser)).offenders ?? []) report('cut-off', `${o.tag} "${o.label}"`, o.box, 'runs past the edge of the screen');
    for (const o of (touch && (await ask(runTouchTargetHeuristicInBrowser)).offenders) || []) report('small-target', `${o.tag} "${o.label}"`, o.box, `${o.width} by ${o.height}px to tap`);
    for (const { count, examples } of await runAxeAudit(page, { rootSelector, rules: ['color-contrast'] })) {
      const faint = await look('describe', examples[0]);
      if (faint) report('color-contrast', faint.name, faint.box, `too faint to read easily${count > 1 ? `, and ${count - 1} more` : ''}`);
    }
  };

  const heard = () => page.evaluate(() => window.__heardSounds.length);
  const tap = async ({ x, y }) => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  /** A closed menu hands the focus back to its button, with a ring and a tooltip. */
  const unfocus = () => page.evaluate(() => window.__labsLook.open() || document.activeElement?.blur());
  /** All a person sees, less the marks that a pointer and the focus leave. No picture when the words already differ from `before`. */
  const sight = async (fullPage, before) => {
    if (touch) await page.mouse.move(0, 0);
    await unfocus();
    const words = `${page.url()} ${await look('layout')}`;
    if (before && words !== before.words) return null;
    const picture = await page.screenshot({ fullPage, style: '[role="tooltip"] { display: none !important }' });
    return { words, fullPage, picture: picture.toString('base64') };
  };
  const unseen = async (before) => {
    const now = await sight(before.fullPage, before);
    return now !== null && samePicture(now.picture, before.picture);
  };
  /** Press a control and say what changed, or null when it could not be pressed. `sure` on a fresh page. */
  const press = async (control, sure) => {
    let spot;
    if (!touch) await look('before');
    // Wait for it to hold still: it may rise under the pointer, the page may be scrolling, or the sheet behind a menu going away.
    for (let last, tries = 0; tries < 10 && !(spot && !spot.over && spot.y === last?.y); tries++) {
      if (tries) await page.waitForTimeout(60);
      last = spot;
      spot = await look('aim', control.key);
      if (spot && !touch) await page.mouse.move(spot.x, spot.y);
    }
    if (spot?.over && sure) report('cannot-press', control.name, spot.place, spot.over);
    if (!spot || spot.over) return null;
    // Some open as the pointer arrives, and a press would shut them again.
    const hover = !touch && control.opens && (await look('after'));
    if (hover?.opened) return { ...hover, place: spot.place, from: hover.from ?? spot.box };
    if (!touch && spot.icon && !control.opens && control.nth < 3 && !control.tipped) {
      control.tipped = true;
      await unfocus();
      // Of an icon alone only its tooltip says what it does. Ours come after 350ms, stay 80ms too long, and may close at a press.
      let tip;
      for (let tries = 0; tries < 6 && !tip; tries++) tip = await page.waitForTimeout(100).then(() => look('tip'));
      const state = here;
      if (tip) await capture(`${control.where} (tooltip)`, tip, spot.box);
      here = state;
    }
    const before = control.opens && !sure ? null : await sight(sure);
    await look('before');
    const already = await heard();
    effects = 0;
    await tap(spot);
    let change;
    let first;
    let same = false;
    for (let last, now, calm = 0, tries = 0; tries < 30; tries++, last = now) {
      await page.waitForTimeout(100);
      change = await look('after');
      now = JSON.stringify(change);
      calm = now === last ? calm + 1 : 0;
      first ??= change.opened?.box;
      // A panel may go on growing for a moment after it opens.
      if (waiting > 0 || calm < (change.opened ? 3 : 1)) continue;
      // Of a thing that should open something, it is enough to know that nothing has.
      const quiet = !change.opened && (!before || (!change.moved && !change.typing && !effects && (await heard()) === already));
      // Give it longer where the answer counts.
      if (quiet && (sure || !before) && tries < 6) continue;
      same = quiet && (!before || (await unseen(before)));
      // A panel may have come up between those two looks.
      if (same || JSON.stringify(await look('after')) === now) break;
    }
    // A tune goes on after the press, and its notes lie apart.
    if ((await heard()) > already) await page.waitForTimeout(200);
    const plays = await page.evaluate((from) => {
      const times = window.__heardSounds.slice(from).map((sound) => sound.heard);
      return Math.max(...times) - Math.min(...times) > 0.1;
    }, already);
    const late = change.opened?.floats ? Math.max(...first.map((edge, k) => Math.abs(edge - change.opened.box[k]))) : 0;
    const jump = change.moved ? `a press moves ${change.moved.name} by ${change.moved.by}px` : late > 4 && `what it opens grows or moves by ${late}px a moment later`;
    return { ...change, jump, plays, place: spot.place, from: change.from ?? spot.box, dead: same };
  };
  /** Close panels until no more than this many are left: with Escape, then by pressing what opened the last. Says how many are. */
  const shut = async (depth, opener) => {
    for (const way of !opener ? [] : opener.unfolds ? [opener] : ['Escape', 'Escape', opener]) {
      const up = await look('open');
      if (up <= depth) break;
      const spot = way.key && (await look('aim', way.key));
      if (!way.key) await page.keyboard.press(way);
      else if (spot && !spot.over) await tap(spot);
      // A second Escape while the first still works would shut the panel behind it too.
      for (let tries = 0; tries < 8 && (await look('open')) >= up; tries++) await page.waitForTimeout(80);
    }
    return look('open');
  };

  const queue = [];
  const sorts = {};
  const enlist = async (trail, panel) => {
    for (const control of await look('controls', panel)) {
      if (met.has(control.key)) continue;
      met.add(control.key);
      const where = [...trail, control].map(({ name }) => name.replace(/^.*?"(.*)"$/, '$1')).join(' > ');
      const sort = control.key.split(' ')[0];
      const nth = (sorts[sort] = (sorts[sort] ?? 0) + 1);
      if (control.behind) missed.push(`${where} (behind a dialog)`);
      else if (!control.opens && LEAVE_ALONE.test(control.name)) left.push(where);
      else queue.push({ ...control, trail, where, nth, more: nth > (trail.length ? 3 : 8) });
    }
    // What opens something first, the innermost while its panel is up. Then what is on the page, and the like of many last.
    queue.sort((a, b) => b.opens - a.opens || (a.opens ? b.trail.length - a.trail.length : a.more - b.more || a.trail.length - b.trail.length));
  };
  /** The controls whose panels are open now, or null when only a reload brings the page back. */
  let at = [];
  /** Open this path of panels, and leave open what it shares with the last. Says whether that worked. */
  const reach = async (trail) => {
    let shared = at?.filter((control, i) => control === trail[i]).length ?? 0;
    const up = at && (await shut(shared, at.at(-1)));
    if (up !== shared) shared = 0;
    if (!at || (up && !shared)) await open();
    for (const control of trail.slice(shared)) if (!(await press(control))?.opened) return false;
    return true;
  };

  await open();
  const plain = await page.screenshot();
  await capture('page');
  // On a page that moves by itself no button looks dead. Some move only once the pointer has.
  await page.mouse.move(width / 2, height / 2).then(settle);
  const still = await sight();
  await page.waitForTimeout(600);
  const moves = !(await unseen(still));

  await enlist(at);
  const deadline = Date.now() + SECONDS * 1000;
  /** Press it, and picture what that opens. Says whether it could. */
  const visit = async (control) => {
    const { trail, opens } = control;
    let fresh;
    const attempt = async () => {
      here = trail.at(-1)?.where ?? 'page';
      const had = loads;
      at = (await reach(trail)) ? trail : null;
      fresh = loads > had;
      return at && press(control, fresh);
    };
    let change = await attempt().catch(() => null);
    if (!change || (!fresh && (change.dead || change.jump || (change.opened?.floats && !opens)))) {
      // What was pressed before it may be to blame, or in the picture. Believe only what a fresh page shows.
      at = null;
      change = await attempt();
    }
    if (!change) return false;
    if (change.dead && control.on) idle.push(control.where);
    else if (change.dead) report('does-nothing', control.name, change.place, 'nothing to see or hear after a press');
    if (change.jump) report('page-jumps', control.name, change.place, change.jump);
    // What goes on playing would pass for the work of the next button.
    if (change.plays) at = null;
    if (!change.opened || !(opens || change.opened.floats)) return true;
    Object.assign(control, { opens: true, unfolds: !change.opened.floats });
    await capture(control.where, change.opened, change.from);
    at = [...trail, control];
    if (at.length < 3) await enlist(at, '[data-labs-look]');
    return true;
  };
  while (queue.length) {
    const control = queue.shift();
    const asked = Date.now() < deadline && !page.isClosed();
    const done = asked && (await visit(control).catch(() => false));
    (done ? tried : missed).push(control.where);
    if (done) continue;
    at = null;
    if (asked && page.isClosed()) report('no-answer', control.name, null, 'the page had not answered a press of it when the time ran out');
  }
  await context.close();
  return { page: target.page, size, width, height, plain, faults, states, tried, missed, left, idle, moves };
}

/** One picture of every state, its faults numbered as in the list. */
async function sheet(printer, { page: from, size, width, height, plain, states, faults }) {
  const text = (s) => s.replace(/[<&]/g, (c) => `&#${c.charCodeAt(0)};`);
  let [columns, area] = [0, 0];
  const figures = states.map((state, i) => {
    const marks = faults.filter((f) => f.box && f.state === state.name);
    // The first picture goes down to the last fault in it, within reason.
    const lowest = Math.max(height, ...marks.map(({ box }) => box[1] + box[3] + 24));
    const tall = i ? state.height : Math.min(state.png.readUInt32BE(20), options.full ? Infinity : Math.min(height + 900, lowest));
    const span = state.width < 500 ? 1 : i || width < 900 ? 2 : 4;
    const z = Math.min(1, (span * 372 - 12) / state.width);
    const rows = Math.ceil(tall * z) + 32;
    columns ||= span;
    area += span * rows;
    const place = ([l, t, w, h]) => `left:${(l - state.x) * z}px;top:${(t - state.y) * z}px;width:${w * z}px;height:${h * z}px`;
    return `<figure style="grid-area:span ${rows} / span ${span}">${text(state.name)}<div style="width:${state.width * z}px;height:${tall * z}px"><img width="${state.png.readUInt32BE(16) * z}" src="data:image/png;base64,${state.png.toString('base64')}">
      ${marks.map(({ n, box }) => `<i style="${place(box)}"><b>${n}</b></i>`).join('')}</div></figure>`;
  });
  // About as wide as it is tall: that shrinks least when a model reads it. Each state goes as high up as it fits.
  columns = Math.max(columns, Math.round(Math.sqrt(area / 372)));
  const paper = await printer.newPage({ viewport: { width: 12 + columns * 372, height: 400 } });
  await paper.setContent(`<!DOCTYPE html><style>
    body { margin: 12px; display: grid; grid: auto-flow dense 1px / repeat(${columns}, 360px); column-gap: 12px; background: #ddd; font: 13px system-ui }
    figure { margin: 0; white-space: nowrap; overflow: hidden }
    div { position: relative; overflow: hidden } i { position: absolute; outline: 2px solid #f0f }
    b { position: absolute; right: 0; bottom: 100%; background: #f0f; color: #fff; font: bold 11px system-ui; padding: 0 3px }</style>${figures.join('')}`);
  const file = path.join(OUT, `${from.replace(/\.html\b/, '').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'home'}-${size}.png`);
  await paper.screenshot({ path: file, fullPage: true });
  fs.writeFileSync(file.replace(/png$/, 'plain.png'), plain);
  await paper.close();
  return file;
}

const looks = [];
const fail = (why) => {
  process.exitCode = 1;
  console.error(why);
};
for (const target of targets) {
  // A page that freezes never answers again. To close it is to fail all that waits for it. (The first is our desk.)
  const timer = setTimeout(() => {
    fail(`Gave up on ${target.page} after ${4 * SECONDS} s`);
    for (const context of browser.contexts().slice(1)) void context.close();
  }, 4000 * SECONDS);
  const sizes = options.widths.split(',');
  const each = await Promise.allSettled(sizes.map((size) => lookAt(target, size)));
  clearTimeout(timer);
  each.forEach(({ value, reason }, i) => (value ? looks.push(value) : fail(`Could not look at ${target.page} at ${sizes[i]}: ${reason.message.split('\n')[0]}`)));
}
// What nobody saw is not without faults.
if (!looks.length) process.exit();
const alike = ({ page, rule, name, detail }) => {
  const from = (first) => RULES.indexOf(rule) >= RULES.indexOf(first);
  const what = /^(covers|cannot-press)$/.test(rule) ? detail.split(' lies over')[0] : from('arrow-not-shared') ? '' : (from('cut-off') && /^\w+\.[\w-]+/.exec(name)?.[0]) || name;
  return [page, rule, what.replace(/\d+/g, '#')].join('|');
};
const groups = Object.values(Object.groupBy(looks.flatMap(({ faults }) => faults), alike));
groups.sort(([a], [b]) => RULES.indexOf(a.rule) - RULES.indexOf(b.rule));
const lines = groups.map((group, i) => {
  for (const fault of group) fault.n = i + 1;
  const [{ page, state, rule, name, box, detail }] = group;
  const more = new Set(group.map((f) => f.name)).size - 1;
  return `${String(i + 1).padStart(3)} ${page} ${[...new Set(group.map((f) => f.size))].join(',')} [${state}] ${rule}: ${name}${box ? ` at ${box.join(',')}` : ''}: ${detail}${more ? ` (+${more} like it)` : ''}`;
});
console.log(lines.slice(0, MOST_LISTED).join('\n') || 'No faults a script can measure.');
const all = path.join(OUT, 'faults.txt');
if (lines.length > MOST_LISTED) console.log(`... and ${lines.length - MOST_LISTED} more, in ${all}`);
const tell = (what, names) => {
  if (!names.length) return;
  console.log(`${what}: ${names.slice(0, 5).join('; ')}${names.length > 5 ? `; and ${names.length - 5} more, in ${all}` : ''}`);
  lines.push(`${what}: ${names.join('; ')}`);
};
for (const { page } of targets) {
  const seen = looks.filter((one) => one.page === page);
  const every = (list) => [...new Set(seen.flatMap((one) => one[list]))];
  const [tried, depth] = [every('tried'), (name) => name.split(' > ').length];
  tell(`Not reached on ${page}`, every('missed').filter((name) => !tried.includes(name)).sort((a, b) => depth(a) - depth(b)));
  tell(`Left alone on ${page}`, every('left'));
  tell(`Did nothing on ${page}, perhaps because already on`, every('idle'));
  if (seen.some(({ moves }) => moves)) console.log(`${page} moves by itself, so a dead button there would not show.`);
}
tell('Blocked, so the pages did without', [...blocked]);
fs.writeFileSync(all, `${lines.join('\n')}\n`);
console.log('Now open each sheet: a script misses most of what an eye sees. The .plain.png beside it is the first screen with no marks, to send.');
await browser.close();
// A page full of 3D can leave the first browser unable to take pictures.
const printer = await chromium.launch();
for (const seen of looks) console.log(await sheet(printer, seen));
console.log(`${Math.round((Date.now() - started) / 1000)} s`);
await printer.close();
process.exit();
