import fs from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from '../labsTest';
import { appForRoute } from '../routeRegistry';
import { pageId } from '../../scripts/pagePictures.mjs';
import type { VisualRouteSpec } from './visualTestUtils';

/**
 * Pictures of whole pages for `npm run pictures` and the pull request comment. The visual suite saves
 * one of every page it checks when `LABS_PICTURES_DIR` is set. The script also runs the suite with
 * `LABS_PICTURES_PAGES`, which picks pages and checks nothing.
 */
const DIR = process.env.LABS_PICTURES_DIR;
const PAGES: string[] | null = process.env.LABS_PICTURES_PAGES
  ? (JSON.parse(process.env.LABS_PICTURES_PAGES) as string[])
  : null;

/** True when the run only takes pictures. */
export const PICTURES_ONLY = PAGES !== null;

/**
 * The pages asked for: `cats` (an app or a page id), `cats-mobile` (one size of a page), or a path
 * such as `/words/?song=1`, which needs no reference picture. Every page when nothing was asked for.
 */
export function pagesToVisit(all: VisualRouteSpec[]): VisualRouteSpec[] {
  if (!PAGES) return all;
  const known = all.flatMap((spec) => {
    const whole =
      PAGES.includes(spec.id) ||
      PAGES.includes(`app:${appForRoute(spec.route)}`);
    const viewports = spec.viewports.filter(
      (v) => whole || PAGES.includes(`${spec.id}-${v}`)
    );
    return viewports.length > 0 ? [{ ...spec, viewports }] : [];
  });
  const paths = PAGES.filter((p) => p.startsWith('/')).map(
    (route): VisualRouteSpec => ({
      id: pageId(route),
      route,
      title: /./,
      readySelector: 'body',
      viewports: ['desktop', 'mobile'],
    })
  );
  return [...known, ...paths];
}

/**
 * Save the page once two pictures in a row match. They are a quarter second apart, so something that
 * eases to a stop, such as the cat's eyes, has stopped. `take` tells repeats of one page apart.
 */
export async function savePicture(
  page: Page,
  name: string,
  mask?: Locator[],
  take = 0
): Promise<void> {
  if (!DIR) return;
  const dir = take === 0 ? DIR : path.join(DIR, `take-${take}`);
  let last: Buffer | null = null;
  for (let i = 0; i < 8; i += 1) {
    if (last) await page.waitForTimeout(250);
    const shot = await page.screenshot({
      fullPage: true,
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
      mask,
    });
    if (last?.equals(shot)) break;
    last = shot;
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), last!);
}
