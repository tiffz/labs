// @vitest-environment jsdom
/**
 * Every npm package we ship has a license we may use without thinking, or a row here that says why
 * it is fine. A row must match the lockfile, and the credits page and the notices must link its source.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LABS_CREDITS_HREF } from './labsCredits';

const root = resolve(__dirname, '../../..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

type LockEntry = { dev?: boolean; license?: string };
const lock = JSON.parse(read('package-lock.json')) as {
  packages: Record<string, LockEntry>;
};

const ALLOWED = [
  'MIT',
  'ISC',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
];
/** The Open Font License covers fonts only, so only font packages may carry it. */
const FONT_PACKAGE = /^@(fontsource|vexflow-fonts)\//;

/** Read the license file in the package before you add a row: the lockfile can be wrong. */
const EXCEPTIONS: Record<
  string,
  { license?: string; source: string; why: string }
> = {
  '@ffmpeg/core': {
    license: 'GPL-2.0-or-later',
    source: 'https://github.com/ffmpegwasm/ffmpeg.wasm',
    why: 'Built with --enable-gpl and x264. Its LICENSE file says MIT, which covers only the wrapper. Not in our build: OGG and FLAC export fetch it from unpkg.',
  },
  'essentia.js': {
    license: 'AGPL-3.0',
    source: 'https://github.com/MTG/essentia.js',
    why: 'Finds tempo and key. We do not change its code, but the build minifies it and strips its license headers. This repo is public. The owner decides whether that is enough for the AGPL.',
  },
  jszip: {
    license: '(MIT OR GPL-3.0-or-later)',
    source: 'https://github.com/Stuk/jszip',
    why: 'Its license file lets us choose, and we choose MIT.',
  },
  lamejsfixbug121: {
    license: 'LGPL-3.0',
    source: 'https://github.com/daidaibg/lamejs-121-bug',
    why: 'Writes MP3s. A rewrite of jump3r-code, which is a rewrite of libmp3lame. Its license file says a commercial program can use it under the restrictions of the LGPL, and that the easiest way is to keep it a separate file, credit and link LAME, and release any changes to it. We credit and link it and change nothing, but bundle it: the owner decides whether that is enough.',
  },
  pako: {
    license: '(MIT AND Zlib)',
    source: 'https://github.com/nodeca/pako',
    why: 'lib/zlib carries the zlib license, which is as free as MIT.',
  },
  'webgl-constants': {
    license: undefined,
    source: 'https://github.com/TimvanScherpenzeel/webgl-constants',
    why: 'Its package.json names no license. Its LICENSE file is MIT. It comes with @react-three/drei, and the build leaves it out.',
  },
};

/** Packages that a source file imports by name, statically or not. */
const importsOf = (source: string) =>
  [
    ...source.matchAll(
      /\b(?:from|import)\s*\(?\s*['"]((?:@[^'"/]+\/)?[^'"./@][^'"/]*)/g
    ),
  ].map(([, name]) => name);

/** A devDependency that the site's own code imports ships too, whatever the lockfile calls it. */
const imported = new Set(
  execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(
      (file) =>
        /\.(tsx?|jsx?|css)$/.test(file) &&
        !/\.(test|spec|stories|config)\.|\/(test|__test__|e2e)\//.test(file) &&
        existsSync(resolve(root, file))
    )
    .flatMap((file) => importsOf(read(file)))
);

/** `name: license` for each shipped package that is neither allowed nor excused. */
const refused = (packages: Record<string, LockEntry>, shipped: Set<string>) =>
  Object.entries(packages)
    .filter(([path]) => path.includes('node_modules/'))
    .map(([path, entry]) => ({
      name: path.split('node_modules/').at(-1)!,
      ...entry,
    }))
    .filter(({ name, dev }) => !dev || name in EXCEPTIONS || shipped.has(name))
    .filter(({ name, license }) => {
      if (name in EXCEPTIONS) return license !== EXCEPTIONS[name].license;
      if (license === 'OFL-1.1') return !FONT_PACKAGE.test(name);
      return !ALLOWED.includes(license ?? '');
    })
    .map(({ name, license }) => `${name}: ${license ?? 'no license'}`);

const page = new DOMParser().parseFromString(
  read(`public${LABS_CREDITS_HREF}`),
  'text/html'
);
const notices = read('THIRD_PARTY_NOTICES.md');

describe('licenses of the packages we ship', () => {
  it('are all allowed, or excused with a reason', () => {
    expect(Object.keys(lock.packages)).toContain('node_modules/react');
    expect(
      refused(lock.packages, imported),
      'Use another package, or read its license file and add a row to EXCEPTIONS'
    ).toEqual([]);
  });

  it('refuses GPL, a missing license, a changed license and OFL code', () => {
    expect(
      refused(
        {
          'node_modules/fine': { license: 'MIT' },
          'node_modules/tool': { license: 'GPL-3.0', dev: true },
          'node_modules/a/node_modules/planted': { license: 'GPL-3.0' },
          'node_modules/blank': {},
          'node_modules/pako': { license: 'GPL-3.0' },
          'node_modules/not-a-font': { license: 'OFL-1.1' },
          'node_modules/jszip': { license: 'GPL-3.0', dev: true },
          'node_modules/dev-but-imported': { license: 'GPL-3.0', dev: true },
        },
        new Set(['dev-but-imported'])
      )
    ).toEqual([
      'planted: GPL-3.0',
      'blank: no license',
      'pako: GPL-3.0',
      'not-a-font: OFL-1.1',
      'jszip: GPL-3.0',
      'dev-but-imported: GPL-3.0',
    ]);
  });

  it('sees every kind of import in the code we ship', () => {
    expect(
      importsOf(`import a from 'one'; import 'two/style.css'; export { b } from "@three/x/y";
        await import(\n  'four'\n); import c from './five'; import d from '@/six';`)
    ).toEqual(['one', 'two', '@three/x', 'four']);
    expect([...imported]).toEqual(
      expect.arrayContaining(['react', 'essentia.js', 'tailwindcss'])
    );
    expect([...imported]).not.toContain('vitest');
  });

  it.each(Object.entries(EXCEPTIONS))(
    'names %s on the credits page and in the notices',
    (name, { source }) => {
      expect(
        Object.keys(lock.packages).some((path) =>
          path.endsWith(`node_modules/${name}`)
        ),
        `${name} is gone, so delete its row`
      ).toBe(true);
      expect(
        page.querySelector(`a[href="${source}"]`)?.textContent?.trim()
      ).toBe(name);
      expect(notices).toContain(`[\`${name}\`](${source})`);
    }
  );
});
