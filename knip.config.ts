import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  // `!` marks what the site itself uses. `npm run knip` runs twice: once with tests, which checks
  // dependencies, and once with `--production`, which leaves tests out and so finds whole
  // files that only tests reach. An export only a test uses still passes.
  entry: [
    // Each app is an index.html plus the main.tsx it loads.
    'src/**/index.html!',
    'src/404.html!',
    'src/**/main.tsx!',
    // Browser tests and the pages that measure for them.
    'e2e/**/*.ts',
    // Story app: loaded only via import() in App.tsx; treat as entries so Knip does not flag exports.
    'src/story/components/BeatChart.tsx',
    'src/story/components/FixedStoryHeader.tsx',
    // Command-line tools import these.
    'scripts/melodia/*.mts!',
  ],
  project: [
    'src/**/*.{ts,tsx}!',
    'public/**/*.js',
    // Test support: helpers and fixtures only tests may use.
    '!src/**/*.test.{ts,tsx}!',
    '!src/**/{test,__test__,e2e}/**!',
    '!src/**/*{F,f}ixture{,s}.ts!',
  ],
  ignore: [
    // Each entry must have a // comment on the line above (enforced by check:knip-config).
    // Public scripts loaded by HTML files
    'public/scripts/analytics.js',
    // Kill-switch service worker deployed to purge stale vite-plugin-pwa SWs
    'public/sw.js',
    // Starter templates (copied into new apps; not imported by the build)
    'src/shared/templates/**',
    // Which app uses which clock; audioPatternRegistry.test.ts checks the apps against it
    'src/shared/audio/platform/audioPatternRegistry.ts',
    // Credits for work made by others; borrowedAssets.test.ts checks the files against it
    'src/shared/legal/borrowedAssets.ts',
    // Checks the rhythm presets from presetIntegrity.test.ts
    'src/shared/rhythm/presetIntegrity.ts',
    // drums-interaction.spec.ts keeps a copy, because a page cannot import it; its test checks the rule
    'src/shared/ui/icons/materialIconGlyphReadiness.ts',
    // Bot that plays the game for wontfix.spec.ts
    'src/corp/wontfix/testPlayer.ts',
    // Tempo benchmark: synthetic songs and the detectors it compares
    'src/shared/beat/regression/{audioBuffer,syntheticAudioGenerator,tempoDetectorCore,tempoDetectorInterface,tempoDetectors}.ts',
    // vite.config.ts runs these, which knip does not follow in production mode
    'src/shared/{debug/debugLogPostBody,drive/resolveViteGoogleApiKeyForDev,utils/trailingSlashRouting}.ts',
    // Quality checks for comic bubbles
    'src/shared/comic/{speechBubblePathGeometry,speechBubbleQuality,speechBubbleValidationHarness}.ts',
    // Quality check for Scrapboard layouts
    'src/scrapboard/audits/scrapboardLayoutAudit.ts',
    // Coverage and size checks for the muscle models
    'src/muscle/{anatomy/{anatomyCoverageLedger,fullBodyRuntimeInventory,glbFileAudit},utils/muscleRegionCoverage,muscleAssetPerfBudget}.ts',
    // Tests check the model names against the first and the curriculum ids against the second
    'src/muscle/curriculum/{muscleLayerClassification,artistStudyManifest}.ts',
  ],
  ignoreDependencies: [
    // Spawned from scripts/audit-pipeline.js (not part of the import graph)
    'jscpd',
    'code-auditor-mcp',
    // Read off disk by e2e/smoke/drums-audio-export.spec.ts, which serves its wasm in place of the
    // unpkg URL audioCodecs.ts loads (no e2e request may leave the machine). Never imported.
    '@ffmpeg/core',
    // Injected into the page by e2e/helpers/axeAudit.ts. `project` leaves out e2e/.
    'axe-core',
  ],
  // Code that saves, syncs or signs in keeps its unused exports until tests cover it (issue #513).
  ignoreIssues: {
    'src/{lyrefly,gesture}/{db,drive}/**': ['exports'],
    'src/encore/{context,drive}/**': ['exports'],
    'src/shared/{drive,google,session}/**': ['exports'],
    'src/sight/storage.ts': ['exports'],
  },
  // Ignore exported types that are part of the public API or used in data structures
  ignoreExportsUsedInFile: true,
  rules: {
    types: 'off', // Disable unused type checking as they're often part of public APIs
  },
  vite: {
    config: 'vite.config.ts',
  },
};

export default config;
