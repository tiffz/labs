// @vitest-environment jsdom
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BORROWED_ASSETS } from './borrowedAssets';
import { LABS_CREDITS_HREF } from './labsCredits';

const root = resolve(__dirname, '../../..');
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);

const MEDIA =
  /\.(mp3|wav|ogg|oga|flac|m4a|aac|aiff?|mp4|webm|mov|midi?|sf2|sfz|glb|gltf|obj|fbx|stl|ttf|otf|woff2?)$/i;
const paths = BORROWED_ASSETS.flatMap((asset) => asset.paths);
const covers = (path: string, file: string) =>
  path.endsWith('/') ? file.startsWith(path) : file === path;

const mediaFiles = git('ls-files').filter(
  (file) => MEDIA.test(file) && !file.startsWith('e2e/')
);
/** Folders of sounds or models that a page loads from someone else's site. */
const remoteMedia = [
  ...new Set(
    git(
      'grep',
      '-hoE',
      'https://[^\'"` ]*/(audio|samples?|sounds?|soundfonts?|models)/[^\'"` ]*',
      '--',
      'src/**/*.ts',
      'src/**/*.tsx',
      ':!*.test.*',
      ':!src/shared/legal/'
    )
  ),
];
const page = new DOMParser().parseFromString(
  readFileSync(resolve(root, `public${LABS_CREDITS_HREF}`), 'utf8'),
  'text/html'
);
const pageText = (page.body.textContent ?? '').replace(/\s+/g, ' ');

describe('borrowed sounds, models and fonts', () => {
  it('finds the media it is meant to check', () => {
    expect(mediaFiles).toContain('src/drums/assets/sounds/dum.wav');
    expect(remoteMedia.length).toBeGreaterThan(0);
  });

  it('says where every one came from', () => {
    const unlisted = [...mediaFiles, ...remoteMedia].filter(
      (file) => !paths.some((path) => covers(path, file))
    );
    expect(
      unlisted,
      'Add its source and license to src/shared/legal/borrowedAssets.ts'
    ).toEqual([]);
  });

  it('lists nothing that is gone', () => {
    const gone = paths.filter(
      (path) =>
        ![...mediaFiles, ...remoteMedia].some((file) => covers(path, file))
    );
    expect(gone).toEqual([]);
  });

  it.each(BORROWED_ASSETS.filter((asset) => asset.status === 'credited'))(
    'credits $credit',
    ({ credit, source }) => {
      expect(pageText).toContain(credit);
      expect(page.querySelector(`a[href="${source}"]`)).not.toBeNull();
    }
  );

  // Shrink this list. A new sound with no known license does not ship.
  it('has only these still to settle', () => {
    const open = BORROWED_ASSETS.filter(
      (asset) => asset.status === 'unresolved'
    );
    expect(open.flatMap((asset) => asset.paths)).toEqual([
      'src/drums/assets/sounds/click.mp3',
      'src/drums/assets/sounds/domestic-living-room.mp4',
      'public/count/voice/',
    ]);
  });
});
