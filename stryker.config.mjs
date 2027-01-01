/**
 * Scoped Stryker mutation testing config for Labs pure-logic modules.
 *
 * Never run repo-wide across 360k lines of UI code — target pure durability, grading, and
 * scheduling modules via `npm run test:mutate -- <preset|source-file>` (scripts/run-mutation-tests.mjs).
 */
export default {
  testRunner: 'vitest',
  vitest: {
    configFile: 'vite.config.ts',
    related: false,
  },
  mutate: [
    'src/shared/rhythm/sectionRepeatSpan.ts',
    'src/sight/scoring/perceptualScore.ts',
    'src/shared/drive/labsPortfolioConflictAnalysis.ts',
  ],
  testFiles: [
    'src/shared/rhythm/sectionRepeatSpan.test.ts',
    'src/sight/scoring/perceptualScore.test.ts',
    'src/shared/drive/labsPortfolioConflictAnalysis.test.ts',
  ],
  ignorePatterns: [
    'dist',
    'public',
    'e2e',
    'docs',
    'tools',
    'workers',
    '.cache',
    '.github',
    'coverage',
    'playwright-report',
    'test-results',
  ],
  coverageAnalysis: 'perTest',
  reporters: ['clear-text', 'progress', 'html'],
  htmlReporter: {
    fileName: '.cache/stryker-report/index.html',
  },
  concurrency: 2,
  timeoutMS: 15000,
  ignoreStatic: true,
  tempDirName: '.cache/stryker-tmp',
};
