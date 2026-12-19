// Throwaway probe, never merged. Opens a page, closes its context, then times how long Drums waits
// for frames. Arms are interleaved and their order rotates, so drift on the runner hits all three.
/* global console, window, performance, requestAnimationFrame -- the page callbacks run in the browser */
import process from 'node:process';
import { chromium } from '@playwright/test';

const base = process.env.BASE;
const rounds = Number(process.env.ROUNDS || 3);
const viewport = { width: 1440, height: 900 };
const launch = () =>
  chromium.launch({ headless: true, args: ['--disable-audio-output'] });
const muscle = { path: '/muscle/', sel: '[data-testid="muscle-app"]' };
const words = { path: '/words/', sel: 'h1' };
const arms = [
  { arm: 'words, same browser', first: words, fresh: false },
  { arm: 'muscle, same browser', first: muscle, fresh: false },
  { arm: 'muscle, fresh browser', first: muscle, fresh: true },
];

async function measure({ arm, first, fresh }, round) {
  let browser = await launch();
  const row = { arm, round };
  try {
    const c1 = await browser.newContext({ viewport });
    const p1 = await c1.newPage();
    let t = Date.now();
    await p1.goto(base + first.path);
    await p1.locator(first.sel).first().waitFor({ timeout: 90_000 });
    row.bootMs = Date.now() - t;
    t = Date.now();
    await c1.close();
    row.closeMs = Date.now() - t;
    if (fresh) {
      await browser.close();
      browser = await launch();
    }
    const c2 = await browser.newContext({ viewport });
    const p2 = await c2.newPage();
    await p2.addInitScript(() => {
      window.__gap = 0;
      let last = performance.now();
      const frame = () => {
        const now = performance.now();
        window.__gap = Math.max(window.__gap, now - last);
        last = now;
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    await p2.goto(`${base}/drums/?rhythm=D-T-__K-D---S---&bpm=120`);
    t = Date.now();
    await p2
      .getByRole('button', { name: /Play rhythm/i })
      .click({ timeout: 90_000 });
    row.drumsClickMs = Date.now() - t;
    row.longestFrameGapMs = Math.round(await p2.evaluate(() => window.__gap));
  } catch (err) {
    row.error = String(err).split('\n')[0];
  } finally {
    await browser.close();
  }
  console.log(`PROBE ${JSON.stringify(row)}`);
}

for (let r = 0; r < rounds; r++)
  for (let i = 0; i < arms.length; i++)
    await measure(arms[(i + r) % arms.length], r + 1);
