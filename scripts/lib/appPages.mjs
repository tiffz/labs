import fs from 'node:fs';
import path from 'node:path';

/**
 * Every page the site ships, found on disk: `index.html`, `cats/index.html`,
 * `drums/universal_tom/index.html`. Paths are relative to `src`. Adding the file adds the page to the
 * route check and the app's own browser test run. The build keeps its own list in
 * `vite.config.ts`, because the order of the inputs decides the order of the stylesheets.
 */
export function listAppPages(repoRoot = process.cwd()) {
  const src = path.join(repoRoot, 'src');
  const foldersIn = (dir) =>
    fs
      .readdirSync(path.join(src, dir), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.posix.join(dir, entry.name))
      .sort();
  return ['.', ...foldersIn('.').flatMap((app) => [app, ...foldersIn(app)])]
    .map((dir) => path.posix.join(dir, 'index.html'))
    .filter((page) => fs.existsSync(path.join(src, page)));
}

/** `cats/overhaul/index.html` is served at `/cats/overhaul/`. */
export const routeOfPage = (page) => `/${page.slice(0, -'index.html'.length)}`;

/** Folder names of the apps: `cats`, `drums`. */
export const listApps = (repoRoot) => [
  ...new Set(listAppPages(repoRoot).flatMap((page) => (page.includes('/') ? [page.split('/')[0]] : []))),
];
