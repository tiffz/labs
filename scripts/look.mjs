#!/usr/bin/env node
/* global window, document, createImageBitmap, OffscreenCanvas -- in functions the browser runs */
/**
 * Look at a screen the way a person does, before you call it done: a picture at each width, every menu and
 * panel open, every button pressed once (tapped below 900px, clicked above), and a list of the faults a
 * script can measure.
 *
 *   npm run look -- /words/ "/drums/?rhythm=D-T-"      at 390, 768 and 1440px
 *   npm run look -- ~/drafts/a.html ~/drafts/b.html    pages in files, which need no server
 *   npm run look -- /words/ --widths 360,700,750x342   a width, or a width x height. Fewer reach more buttons
 *   npm run look -- /words/ --press "More for Verse"   press this first, then look (repeat it for a path)
 *   npm run look -- /words/ --full --out ~/shots       picture the whole page, not its first screen, and put the sheets there
 *   npm run look -- /words/ --base https://labs.tiffzhang.com
 *
 * It is a tool, not a gate: it exits 0 when it finds faults, and 1 only when it could not look.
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

/** For each page and width. */
const PRESS_SECONDS = 40;
const MOST_LISTED = 45;
/** Signing in, leaving and deleting are not for a script to try. A reset has nothing to do yet. */
const LEAVE_ALONE = /\b(sign|log) ?(in|up|out)\b|\b(delete|remove|erase|clear|discard|reset|google|spotify|drive|connect|back|home)\b/i;
/** Worst first. Things under one lid share a line; from `cut-off` on, things built alike do; from `arrow-not-shared` on, a whole page does. */
const RULES = ['console-error', 'does-nothing', 'cannot-press', 'off-screen', 'covers', 'page-jumps', 'sideways-scroll', 'cut-off', 'sticks-out', 'number-cut-off',
  'stray-scroll', 'out-of-line', 'uneven-row', 'uneven-edge', 'arrow-off-centre', 'arrow-touches-text', 'ragged-row', 'heavy-bar', 'wide-gutter',
  'box-in-box', 'said-twice', 'color-contrast', 'small-target', 'arrow-not-shared', 'wrong-font', 'small-text'];

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    widths: { type: 'string', default: '390,768,1440' },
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
const targets = positionals.map((page) => {
  const file = page.startsWith('file:') ? fileURLToPath(page) : typed(page);
  if (!page.endsWith('.html') || !fs.existsSync(file)) return { page };
  return { page: path.join(path.basename(path.dirname(file)), path.basename(file)), url: pathToFileURL(file).href };
});

const started = Date.now();
let { base } = options;
let server;
if (!base && targets.some(({ url }) => !url)) {
  const root = process.cwd();
  base = `http://127.0.0.1:${resolveDevServerPort(root, {})}`;
  // Another checkout may hold the port, so ask for a file that only this one has.
  if (!(await fetch(`${base}/@fs${encodeURI(root)}/package.json`).then((r) => r.ok, () => false))) {
    const { createServer } = await import('vite');
    const port = resolveDevServerPort(root);
    server = await createServer({ server: { port, open: false }, logLevel: 'error' });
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

/** Every fault, state and miss of one page at one size. */
async function lookAt(target, size, { pressed, openers }) {
  const [width, height = width < 900 ? 844 : 900] = size.split('x').map(Number);
  const touch = width < 900;
  const url = target.url ?? new URL(target.page, base).href;
  const { origin } = new URL(url);
  const context = await browser.newContext({ baseURL: base, viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce', bypassCSP: true, serviceWorkers: 'block' });
  await context.route((to) => isBlockedExternalUrl(to.href) && to.origin !== origin, (route) => route.abort('blockedbyclient'));
  // The dev server has tools that start test runs and write files.
  await context.route(/\/__(debug|regression)/, (route) => route.fulfill({ status: 204 }));
  // On a live site a press may ask for things, never send them.
  if (options.base) await context.route('**', (route) => (/GET|HEAD|OPTIONS/.test(route.request().method()) ? route.fallback() : route.abort('blockedbyclient')));
  // Copying succeeds, and copies nothing: the clipboard belongs to the person at this Mac. No crash report goes out either.
  await context.addInitScript('globalThis.__name = (f) => f; navigator.sendBeacon = () => true; if (navigator.clipboard) navigator.clipboard.writeText = navigator.clipboard.write = async () => {}');
  await context.addInitScript(seedRandomInBrowser);
  await context.addInitScript(installLook);
  await context.addInitScript(() =>
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = `.labs-local-dev-badge { display: none }
        *, ::before, ::after { transition-duration: 1ms !important; animation-duration: 1ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; caret-color: transparent !important }`;
      document.head.append(style);
    })
  );
  const page = waitForAppOnLoad(await context.newPage());
  await installHeardSoundsProbe(page);
  const cdp = await context.newCDPSession(page);
  const look = (what, ...given) => page.evaluate(([name, rest]) => window.look[name](...rest), [what, given]);

  const [faults, states, missed, met] = [[], [], [], new Set()];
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
  page.on('dialog', (dialog) => (effects++, dialog.dismiss()));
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
    if (origin !== 'null') await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
    if (/\/encore\/.*#/.test(url)) await enterEncoreApp(page);
    const answer = await page.goto(url);
    if (answer && !answer.ok()) throw new Error(`it answered ${answer.status()}`);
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

    const rootSelector = opened ? '[data-look-panel]' : 'body';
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
  const unfocus = () => page.evaluate(() => window.look.open() || document.activeElement?.blur());
  /** All a person sees, less the marks that a pointer and the focus leave. No picture when the words already differ from `before`. */
  const sight = async (before) => {
    if (touch) await page.mouse.move(0, 0);
    await unfocus();
    const words = `${page.url()} ${await look('layout')}`;
    if (before && words !== before.words) return null;
    const picture = await page.screenshot({ style: '[role="tooltip"] { display: none !important }' });
    return { words, picture: picture.toString('base64') };
  };
  const unseen = async (before) => {
    const now = await sight(before);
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
      // Of an icon alone only its tooltip says what it does. Ours wait 350ms, and a press may close them.
      await page.waitForTimeout(330);
      const tip = await look('tip');
      const state = here;
      if (tip) await capture(`${called([...control.trail, control])} (tooltip)`, tip, spot.box);
      here = state;
    }
    const before = control.opens && !sure ? null : await sight();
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
      const quiet = !change.opened && (!before || (!change.moved && !effects && (await heard()) === already));
      // Give it longer where the answer counts.
      if (quiet && (sure || !before) && tries < 6) continue;
      same = quiet && (!before || (await unseen(before)));
      // A panel may have come up between those two looks.
      if (same || JSON.stringify(await look('after')) === now) break;
    }
    if (same && control.spent) {
      // The chosen one of a set does nothing when chosen again. It is that if it loses its looks to another.
      const rival = await look('rival', LEAVE_ALONE.source);
      if (rival) await tap(rival);
      await page.waitForTimeout(300);
      same = !(await look('replaced'));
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
    for (const way of [...(opener?.unfolds ? [] : ['Escape', 'Escape']), ...(opener?.opens ? [opener] : [])]) {
      const up = await look('open');
      if (up <= depth) break;
      const spot = way.key && (await look('aim', way.key));
      if (way === 'Escape') await page.keyboard.press(way);
      else if (spot && !spot.over) await tap(spot);
      // A second Escape while the first still works would shut the panel behind it too.
      for (let tries = 0; tries < 8 && (await look('open')) >= up; tries++) await page.waitForTimeout(80);
    }
    return look('open');
  };

  const queue = [];
  const sorts = {};
  const add = (control) => {
    queue.push(control);
    // What opens something first, the innermost while its panel is up. Then what is on the page, and the like of many last.
    queue.sort((a, b) => b.opens - a.opens || (a.opens ? b.trail.length - a.trail.length : a.more - b.more || a.trail.length - b.trail.length));
  };
  const enlist = async (trail, panel) => {
    for (const control of await look('controls', panel)) {
      if (met.has(control.key)) continue;
      met.add(control.key);
      const why = control.behind ? 'behind a dialog' : !control.opens && LEAVE_ALONE.test(control.name) && 'left alone';
      if (why) missed.push({ ...control, name: `${called([...trail, control])} (${why})` });
      if (why) continue;
      const sort = control.key.split(' ')[0];
      sorts[sort] = (sorts[sort] ?? 0) + 1;
      add({ ...control, trail, nth: sorts[sort], more: sorts[sort] > (trail.length ? 3 : 8) });
    }
  };
  const called = (trail) => trail.map(({ name }) => name.replace(/^.*?"(.*)"$/, '$1')).join(' > ');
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
  await capture('page');
  await enlist(at);
  const deadline = Date.now() + PRESS_SECONDS * 1000;
  /** Press it, and picture what that opens. Says which it did, or null when it could not. */
  const visit = async (control, name) => {
    const { trail, opens } = control;
    let fresh;
    const attempt = async () => {
      here = called(trail) || 'page';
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
    if (!change) return null;
    if (change.dead) report('does-nothing', control.name, change.place, 'nothing to see or hear after a press');
    if (change.jump) report('page-jumps', control.name, change.place, change.jump);
    // What goes on playing would pass for the work of the next button. So would the press of a neighbour.
    if (change.plays || control.spent) at = null;
    if (!change.opened || !(opens || change.opened.floats)) return 'pressed';
    if (!opens) openers.add(control.key);
    Object.assign(control, { opens: true, unfolds: !change.opened.floats });
    await capture(name, change.opened, change.from);
    at = [...trail, control];
    if (at.length < 3) await enlist(at, '[data-look-panel]');
    return 'opens';
  };
  const others = [];
  while (queue.length || others.length) {
    if (!queue.length) await Promise.all(others.splice(0));
    // What another width found to open something comes first here too.
    const [control] = queue.splice(Math.max(0, queue.findIndex(({ key }) => openers.has(key))), 1);
    if (!control) continue;
    control.opens ||= openers.has(control.key);
    // A click can fail where a tap works: a button that redraws itself as it takes the focus loses the click.
    const once = control.more ? control.key : `${touch ? 'tap' : 'click'} ${control.key}`;
    const other = !control.opens && pressed.get(once);
    if (other) {
      // Another width has this one. It comes back here if it opens something, or if that width could not press it.
      others.push(other.then((known) => known === 'pressed' || add({ ...control, opens: known === 'opens' })));
      continue;
    }
    const name = called([...control.trail, control]);
    if (Date.now() < deadline) {
      const visiting = visit(control, name).catch(() => null);
      pressed.set(once, visiting);
      if (await visiting) continue;
      pressed.delete(once);
      at = null;
    }
    missed.push({ ...control, name });
  }
  await context.close();
  return { page: target.page, size, width, height, faults, states, missed };
}

/** One picture of every state, its faults numbered as in the list. */
async function sheet(printer, { page: from, size, width, height, states, faults }) {
  const text = (s) => s.replace(/[<&]/g, (c) => `&#${c.charCodeAt(0)};`);
  const cells = states.map((state, i) => {
    const marks = faults.filter((f) => f.box && f.state === state.name);
    // The first picture goes down to the last fault in it, within reason.
    const lowest = Math.max(height, ...marks.map(({ box }) => box[1] + box[3] + 24));
    const tall = i ? state.height : Math.min(state.png.readUInt32BE(20), options.full ? Infinity : Math.min(height + 900, lowest));
    const span = state.width < 500 ? 1 : i || width < 900 ? 2 : 4;
    const z = Math.min(1, (span * 372 - 12) / state.width);
    return { state, marks, span, z, tall: tall * z };
  });
  // About as wide as it is tall: that shrinks least when a model reads it. Each state goes as high up as it fits.
  const columns = Math.max(cells[0].span, Math.round(Math.sqrt(cells.reduce((sum, { span, tall }) => sum + span * (tall + 32), 0) / 372)));
  const tops = Array(columns).fill(12);
  const figures = cells.map(({ state, marks, span, z, tall }) => {
    const free = tops.slice(span - 1).map((_, column) => Math.max(...tops.slice(column, column + span)));
    const top = Math.min(...free);
    const column = free.indexOf(top);
    tops.fill(top + tall + 32, column, column + span);
    const place = ([l, t, w, h]) => `left:${(l - state.x) * z}px;top:${(t - state.y) * z}px;width:${w * z}px;height:${h * z}px`;
    return `<figure style="left:${12 + column * 372}px;top:${top}px;width:${span * 372 - 12}px">${text(state.name)}<div style="width:${state.width * z}px;height:${tall}px"><img width="${state.width * z}" src="data:image/png;base64,${state.png.toString('base64')}">
      ${marks.map(({ n, box }) => `<i style="${place(box)}"><b>${n}</b></i>`).join('')}</div></figure>`;
  });
  const paper = await printer.newPage({ viewport: { width: 12 + columns * 372, height: 400 } });
  await paper.setContent(`<!DOCTYPE html><style>
    body { margin: 0; height: ${Math.max(...tops)}px; background: #ddd; font: 13px system-ui }
    figure { position: absolute; margin: 0; white-space: nowrap; overflow: hidden }
    div { position: relative; overflow: hidden } i { position: absolute; outline: 2px solid #f0f }
    b { position: absolute; right: 0; bottom: 100%; background: #f0f; color: #fff; font: bold 11px system-ui; padding: 0 3px }</style>${figures.join('')}`);
  const file = path.join(OUT, `${from.replace(/\.html$/, '').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'home'}-${size}.png`);
  await paper.screenshot({ path: file, fullPage: true });
  await paper.close();
  return file;
}

const looks = [];
for (const target of targets) {
  // Side by side in one browser. What one width has pressed, the others skip, unless it opens something.
  const pressed = new Map();
  const openers = new Set();
  const sizes = options.widths.split(',');
  const each = await Promise.allSettled(sizes.map((size) => lookAt(target, size, { pressed, openers })));
  each.forEach(({ value, reason }, i) => {
    if (value) return looks.push({ ...value, missed: value.missed.filter(({ opens, key }) => opens || !['', 'tap ', 'click '].some((by) => pressed.has(by + key))).map(({ name }) => name) });
    process.exitCode = 1;
    console.error(`Could not look at ${target.page} at ${sizes[i]}: ${reason.message.split('\n')[0]}`);
  });
}
const alike = ({ page, rule, name, detail }) => {
  const from = (first) => RULES.indexOf(rule) >= RULES.indexOf(first);
  const what = /^(covers|cannot-press)$/.test(rule) ? detail.split(' lies over')[0] : from('arrow-not-shared') ? '' : (from('cut-off') && /^\w+\.[\w-]+/.exec(name)?.[0]) || name;
  return [page, rule, what].join('|').replace(/\d+/g, '#');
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
for (const { page } of targets) {
  const missed = [...new Set(looks.filter((seen) => seen.page === page).flatMap((seen) => seen.missed))];
  // Those it had no time for come first, and of them the ones on the page itself.
  const rank = (name) => name.split(' > ').length + (/\((behind a dialog|left alone)\)$/.test(name) ? 9 : 0);
  missed.sort((a, b) => rank(a) - rank(b));
  if (!missed.length) continue;
  console.log(`Not reached on ${page}: ${missed.length}, such as ${missed.slice(0, 5).join('; ')}. All: ${all}`);
  lines.push(`Not reached on ${page}: ${missed.join('; ')}`);
}
fs.writeFileSync(all, `${lines.join('\n')}\n`);
console.log('Now open each sheet: a script misses most of what an eye sees.');
await browser.close();
// A page full of 3D can leave the first browser unable to take pictures.
const printer = await chromium.launch();
for (const seen of looks) console.log(await sheet(printer, seen));
console.log(`${Math.round((Date.now() - started) / 1000)} s`);
await printer.close();
await server?.close();
process.exit();
