/**
 * Runtime dependencies whose update can change what a user sees while every build and type check
 * stays green, and the tests that would notice.
 *
 * Dependabot auto-merges minor and patch bumps on green CI, in weekly groups of 16-22 packages. That
 * green means something only for behaviour a test checks. three-bvh-csg 0.0.17 -> 0.0.18 (#67) moved
 * its output into brush-local space; nothing checked the output, and Forms drew its intersection
 * lines in empty space for four months.
 *
 * Every runtime dependency on a 0.x version must be listed (derived from package.json by
 * `src/shared/riskyDependencies.test.ts`, so a new one fails until it is registered): under semver a
 * 0.x minor or patch may break the API, yet Dependabot files it as minor or patch. Others are listed
 * by judgment, because they draw or encode what the user keeps.
 *
 * Each entry names:
 * - `why`: what breaks for the user if the library changes behaviour.
 * - `group`: its Dependabot group in `.github/dependabot.yml`, for 0.x packages. Coupled packages
 *   share one (three's stack peers on itself; @ffmpeg/ffmpeg drives @ffmpeg/core's worker).
 * - `tests`: test file -> the output it checks, as the user sees it. Vitest files run in full on
 *   any `package*.json` change; Playwright specs run there too (`npm run check:e2e-reach`).
 * - `gap` (only for packages not on 0.x): why no behaviour test exists yet, and what would close it.
 */
export const RISKY_DEPENDENCIES = {
  three: {
    why: '0.x, and every r-release is a breaking release. Draws and picks every Forms and Muscle scene.',
    group: 'three',
    tests: {
      'e2e/smoke/forms-intersection-lines.spec.ts': 'intersection lines are painted only over the forms, in canvas pixels',
      'src/muscle/components/canvas/meshBvhPicking.regression.test.ts': 'canvas picks on every shipped model match three’s own raycast',
    },
  },
  'three-bvh-csg': {
    why: '0.0.x. Computes the Forms intersection curves; 0.0.18 moved them into the wrong space (#67).',
    group: 'three',
    tests: {
      'src/forms/utils/intersectionComputer.test.ts': 'curves lie on both solids’ surfaces, in world space',
      'e2e/smoke/forms-intersection-lines.spec.ts': 'intersection lines are painted only over the forms, in canvas pixels',
    },
  },
  'three-mesh-bvh': {
    why: '0.x. Every click on the Muscle canvas picks through its raycast; three-bvh-csg also builds on it.',
    group: 'three',
    tests: {
      'src/muscle/components/canvas/meshBvhPicking.regression.test.ts': 'accelerated hits and picks equal three’s brute-force raycast',
      'src/muscle/components/canvas/attachmentSites.test.ts': 'origin and insertion land at the right ends on real Z-Anatomy bones',
    },
  },
  '@ffmpeg/ffmpeg': {
    why: '0.x. Encodes OGG and FLAC exports; drives @ffmpeg/core, whose version the CDN URL pins.',
    group: 'ffmpeg',
    tests: {
      'e2e/smoke/drums-audio-export.spec.ts': 'Drums OGG and FLAC exports decode to the WAV’s length and loudness',
    },
  },
  '@ffmpeg/util': {
    why: '0.x. Feeds the WAV into ffmpeg and builds the core’s blob URLs.',
    group: 'ffmpeg',
    tests: {
      'e2e/smoke/drums-audio-export.spec.ts': 'Drums OGG and FLAC exports decode to the WAV’s length and loudness',
    },
  },
  'essentia.js': {
    why: '0.x. Detects tempo and key for Stanza, Encore and Find the Beat.',
    group: 'essentia',
    tests: {
      'src/shared/beat/beatAnalysisSampleRate.test.ts': 'detects 100, 120 and 140 BPM drum loops within 2%',
    },
  },
  'material-symbols': {
    why: '0.x. A renamed or dropped glyph renders as its ligature text, clipped, in every app’s toolbar.',
    group: 'material-symbols',
    tests: {
      'src/drums/e2e/drums-interaction.spec.ts': 'playback and toolbar icons render as glyphs, not clipped ligature text',
      'e2e/smoke/icon-font-layout-shift.spec.ts': 'the icon font swap moves nothing more than 2px on six icon-dense routes',
    },
  },
  vexflow: {
    why: 'Draws every staff in Drums, Chords, Words, Melodia, Maqam and Encore.',
    tests: {
      'e2e/visual/apps.visual.spec.ts': 'screenshot of every app’s notation against its baseline',
      'e2e/playback-ui-regressions.spec.ts': 'notation renders and its highlight advances during playback',
      'e2e/smoke/drums-score-export.spec.ts': 'a long rhythm exports as a non-trivial PNG score',
    },
  },
  lamejsfixbug121: {
    why: 'Unmaintained fork that encodes every MP3 export.',
    tests: {
      'e2e/smoke/drums-audio-export.spec.ts': 'Drums MP3 export decodes to the WAV’s length and loudness',
    },
  },
  'pdfjs-dist': {
    why: 'Renders every page in the Zine Box reader.',
    tests: {
      'e2e/smoke/zinebox-pdf-reader.spec.ts': 'an imported PDF’s cover and each page paint their own colour in the reader',
    },
  },
};
