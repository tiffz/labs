/**
 * The rules behind the before-and-after pictures (docs/VISUAL_REGRESSION_AGENT.md § Pictures for a
 * person). `page-pictures.mjs` takes them, `post-page-pictures.mjs` puts them on the pull request.
 * Tested in src/shared/pagePictures.test.ts.
 */

/** Where pictures are written. Git ignores it. */
export const PICTURES_DIR = 'page-pictures';
/** Finds this tool's comment again, so a push updates it instead of adding another. */
export const COMMENT_MARK = '<!-- labs-page-pictures -->';
/** Pictures shown open in a comment; the rest fold away. */
export const SHOWN_OPEN = 6;

/** File-safe name for a page given as a path, such as `/words/?song=1`. */
export function pageId(route) {
  return (
    route
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase() || 'home'
  );
}

/** Apps whose own files changed, and whether anything every app uses changed too. */
export function appsTouched(files) {
  const apps = new Set();
  let shared = false;
  for (const file of files) {
    if (/\.(md|test\.tsx?)$/.test(file)) continue;
    const app = file.match(/^src\/([^/]+)\//)?.[1];
    if (app && app !== 'shared' && app !== 'types') apps.add(app);
    else if (
      /^(src\/(shared|types)\/|public\/|vite\.config|package(-lock)?\.json$)/.test(
        file
      )
    )
      shared = true;
  }
  return { apps: [...apps].sort(), shared };
}

/**
 * Rectangles that differ between two RGBA pictures, with near neighbours joined. Both pictures come
 * from one browser on one machine, so an unchanged page matches exactly and small limits are safe.
 *
 * Runs inside the browser, which decodes the PNGs: it must not use anything outside itself.
 */
export function changedAreas(a, b) {
  const TILE = 8;
  const JOIN = 3;
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  const cols = Math.ceil(width / TILE);
  const rows = Math.ceil(height / TILE);
  const counts = new Uint8Array(cols * rows);
  const at = (p, x, y, c) =>
    x < p.width && y < p.height ? p.data[(y * p.width + x) * 4 + c] : -255;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let most = 0;
      for (let c = 0; c < 3; c += 1)
        most = Math.max(most, Math.abs(at(a, x, y, c) - at(b, x, y, c)));
      if (most > 8)
        counts[Math.floor(y / TILE) * cols + Math.floor(x / TILE)] += 1;
    }
  }
  const areas = [];
  const seen = new Uint8Array(cols * rows);
  for (let start = 0; start < counts.length; start += 1) {
    if (seen[start] || counts[start] < 2) continue;
    seen[start] = 1;
    const queue = [start];
    let [left, top, right, bottom] = [cols, rows, 0, 0];
    while (queue.length > 0) {
      const tile = queue.pop();
      const tx = tile % cols;
      const ty = (tile - tx) / cols;
      left = Math.min(left, tx);
      right = Math.max(right, tx + 1);
      top = Math.min(top, ty);
      bottom = Math.max(bottom, ty + 1);
      for (
        let ny = Math.max(0, ty - JOIN);
        ny <= Math.min(rows - 1, ty + JOIN);
        ny += 1
      ) {
        for (
          let nx = Math.max(0, tx - JOIN);
          nx <= Math.min(cols - 1, tx + JOIN);
          nx += 1
        ) {
          const next = ny * cols + nx;
          if (seen[next] || counts[next] < 2) continue;
          seen[next] = 1;
          queue.push(next);
        }
      }
    }
    areas.push({
      x: left * TILE,
      y: top * TILE,
      width: (right - left) * TILE,
      height: (bottom - top) * TILE,
    });
  }
  return areas;
}

/**
 * Drop the changes that sit where the page moves by itself, such as a cat looking about. `moving` is
 * what differed between two pictures of the same code.
 */
export function withoutMovement(areas, moving) {
  const NEAR = 24;
  const touches = (a, b) =>
    a.x < b.x + b.width + NEAR &&
    b.x < a.x + a.width + NEAR &&
    a.y < b.y + b.height + NEAR &&
    b.y < a.y + a.height + NEAR;
  return areas.filter((area) => !moving.some((m) => touches(area, m)));
}

/** The part of the page worth showing: every change, with some page around it. */
export function cropFor(areas, pageHeight) {
  const AROUND = 64;
  const LEAST = 260;
  const MOST = 1400;
  const top = Math.max(0, Math.min(...areas.map((a) => a.y)) - AROUND);
  const bottom = Math.min(
    pageHeight,
    Math.max(...areas.map((a) => a.y + a.height)) + AROUND
  );
  const height = Math.min(MOST, Math.max(LEAST, bottom - top));
  return {
    top: Math.max(0, Math.min(top, pageHeight - height)),
    height: Math.min(height, pageHeight),
    cut: bottom - top > MOST,
  };
}

/** The pull request comment, or null when there is nothing to say. */
export function commentFor(pages, urlOf, hadComment) {
  if (pages.length === 0) {
    return hadComment
      ? `${COMMENT_MARK}\nNo page looks different any more, as of the newest push.`
      : null;
  }
  // Names reach a comment written with a token that can write, so allow only what they should hold.
  const block = (p) =>
    `**${p.name.replace(/[^a-z0-9-]/gi, '')}**${p.cut ? ' (changes go on further down the page)' : ''}\n\n![before and after](${urlOf(p)})`;
  const open = pages.slice(0, SHOWN_OPEN).map(block);
  const rest = pages.slice(SHOWN_OPEN).map(block);
  return [
    COMMENT_MARK,
    `### ${pages.length === 1 ? '1 page looks' : `${pages.length} pages look`} different`,
    ...open,
    ...(rest.length > 0
      ? [
          `<details><summary>${rest.length} more</summary>\n`,
          ...rest,
          '</details>',
        ]
      : []),
    'Before is `main`. Only pages with a reference picture are checked, so a menu or dialog may have changed without showing here.',
  ].join('\n\n');
}
