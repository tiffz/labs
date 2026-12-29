#!/usr/bin/env node
/**
 * Put the pictures from `page-pictures.mjs` on the pull request, as one comment that later pushes
 * update. Uses no packages: this job's token can write, so nothing from npm runs beside it.
 *
 *   PR=437 GH_REPO=owner/name GH_TOKEN=… node scripts/post-page-pictures.mjs <dir>
 *
 * The files go on a ref of their own, `refs/page-pictures/<pr>/<n>`, a commit with no history. A
 * clone or fetch never downloads it, and GitHub starts no workflow for it.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { COMMENT_MARK, commentFor } from './pagePictures.mjs';

const { PR, GH_REPO } = process.env;
if (!/^\d+$/.test(PR ?? '') || !GH_REPO) {
  console.error('post-page-pictures: set PR and GH_REPO.');
  process.exit(2);
}
const api = (route, body, method = body ? 'POST' : 'GET') =>
  JSON.parse(
    execFileSync(
      'gh',
      [
        'api',
        '-X',
        method,
        `repos/${GH_REPO}/${route}`,
        ...(body ? ['--input', '-'] : []),
      ],
      {
        encoding: 'utf8',
        input: body && JSON.stringify(body),
        maxBuffer: 64 * 1024 * 1024,
      }
    )
  );

const list = path.join(process.argv[2] ?? 'page-pictures', 'pictures.json');
if (!existsSync(list)) {
  // The camera broke or never ran. Say nothing: "no page looks different" would be a guess.
  console.log('post-page-pictures: no pictures.json, so nothing to post.');
  process.exit(0);
}
const { pages } = JSON.parse(readFileSync(list, 'utf8'));

let old = null;
for (let n = 1; !old; n += 1) {
  const comments = api(`issues/${PR}/comments?per_page=100&page=${n}`);
  old =
    comments.find(
      (c) =>
        c.user.login === 'github-actions[bot]' &&
        c.body.startsWith(COMMENT_MARK)
    ) ?? null;
  if (comments.length < 100) break;
}

let commit = null;
if (pages.length > 0) {
  const tree = pages.map((p) => {
    const file = path.basename(p.file);
    const content = readFileSync(path.join(path.dirname(list), file)).toString(
      'base64'
    );
    return {
      path: file,
      mode: '100644',
      type: 'blob',
      sha: api('git/blobs', { content, encoding: 'base64' }).sha,
    };
  });
  commit = api('git/commits', {
    message: `Page pictures for #${PR}`,
    tree: api('git/trees', { tree }).sha,
    parents: [],
  }).sha;
  // Named after the commit, so nothing is ever overwritten.
  api('git/refs', {
    ref: `refs/page-pictures/${PR}/${commit.slice(0, 12)}`,
    sha: commit,
  });
}

const body = commentFor(
  pages,
  (p) =>
    `https://raw.githubusercontent.com/${GH_REPO}/${commit}/${path.basename(p.file)}`,
  old !== null
);
if (body && old) api(`issues/comments/${old.id}`, { body }, 'PATCH');
else if (body) api(`issues/${PR}/comments`, { body });
console.log(
  `post-page-pictures: ${pages.length} pictures, comment ${body ? (old ? 'updated' : 'added') : 'not needed'}.`
);
