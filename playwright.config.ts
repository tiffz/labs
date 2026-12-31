import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import {
  DEFAULT_DEV_PORT,
  resolveDevServerPort,
} from './scripts/labs-dev-port.mjs';

const configDir = path.dirname(fileURLToPath(import.meta.url));

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Per-checkout dev-server port. The main worktree keeps 5173; every linked
 * worktree derives its own, so two parallel sessions cannot silently adopt each
 * other's Vite through `reuseExistingServer`. Rationale and the derivation live
 * in `scripts/labs-dev-port.mjs` — one copy, because `.husky/pre-push` needs the
 * same answer. Override with `LABS_E2E_PORT`.
 */
const DEV_SERVER_PORT = resolveDevServerPort(configDir);
const DEV_SERVER_URL = `http://127.0.0.1:${DEV_SERVER_PORT}`;

/**
 * Say it out loud — a silently relocated server is the same class of problem as
 * a silently shared one — but only when Playwright is actually running, and only
 * on stderr.
 *
 * This file is imported by tools that parse another command's JSON off stdout
 * (knip's export ratchet is one), and a stray `console.info` there is not a log
 * line, it is a parse error in an unrelated check.
 */
const RUNNING_PLAYWRIGHT = process.argv.some((arg) =>
  arg.includes('playwright')
);
if (DEV_SERVER_PORT !== DEFAULT_DEV_PORT && RUNNING_PLAYWRIGHT) {
  process.stderr.write(
    `[playwright] linked worktree — using ${DEV_SERVER_URL} (override with LABS_E2E_PORT)\n`
  );
}

/**
 * Ignore agent-isolation worktrees **nested under this checkout** (`<root>/.claude/worktrees/...`),
 * which are full copies of the repo and would double-run every spec.
 *
 * Anchored to `configDir`, and a RegExp rather than a glob, for two separate reasons:
 *
 * 1. Playwright matches `testIgnore` against the ABSOLUTE file path, so the bare `**<slash>.claude/**`
 *    glob this replaces also matched every spec whenever the checkout itself lived under a
 *    `.claude/` directory — i.e. while working *inside* one of those worktrees, where it silently
 *    reduced the suite to "No tests found" and made the pre-push e2e gate unrunnable.
 * 2. A checkout path may contain glob metacharacters (this repo lives in
 *    `labs [second checkout]`, where `[...]` is a character class), so an anchored *glob* would
 *    silently fail to match and let the nested worktrees back in.
 */
const NESTED_AGENT_WORKTREES = new RegExp(
  `^${escapeRegExp(configDir + path.sep + '.claude' + path.sep)}`
);

/**
 * Local macOS e2e renders WebGL on the real GPU. Default headless Chromium uses SwiftShader, a CPU
 * renderer: Muscle Memory's full-body atlas took 167s to become ready on SwiftShader and 10s on Metal,
 * measured back to back on the same M1 under load. A shared dev machine with parallel agent
 * sessions starved SwiftShader past every budget, so the muscle smokes failed pre-push whatever the
 * change. CI (Linux, no GPU) and the visual project keep software rendering, so baselines are
 * unaffected. Opt out with LABS_E2E_SOFTWARE_GL=1.
 */
const LOCAL_HARDWARE_GL =
  !process.env.CI &&
  process.platform === 'darwin' &&
  process.env.LABS_E2E_SOFTWARE_GL !== '1';
const HARDWARE_GL_ARGS = [
  '--use-angle=metal',
  '--enable-gpu',
  '--ignore-gpu-blocklist',
];

/** `npm run pictures` serves the commit a branch started from out of this folder. */
const PICTURES_SERVE = process.env.LABS_PICTURES_SERVE;

export default defineConfig({
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['./e2e/visual/visualLastRunReporter.ts'],
  ],
  // Discover tests in app folders (e.g., src/cats/e2e, src/zines/e2e, src/corp/e2e) and legacy root e2e/
  testDir: '.',
  testMatch: ['src/**/e2e/**/*.spec.ts', 'e2e/**/*.spec.ts'],
  testIgnore: [NESTED_AGENT_WORKTREES],
  timeout: 30_000,
  retries: 0,
  // Cap local parallelism to keep peak memory low. Playwright's default (~50% of
  // cores → 4 Chromium here) spikes RAM on a 16GB dev machine and can push it
  // into swap, slowing renders enough to flake the tail-end playback specs during
  // the pre-push. CI runners have dedicated RAM and keep the default for speed.
  // Override locally with LABS_E2E_WORKERS.
  workers: process.env.CI
    ? undefined
    : Number(process.env.LABS_E2E_WORKERS) || 2,
  expect: {
    // Playwright gives an assertion 5 s of a 30 s test. A CI runner or a busy Mac can be slower than
    // that and still be right. A passing check returns at once, so only a failing one waits longer.
    timeout: 10_000,
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      maxDiffPixelRatio: 0.01,
    },
  },
  use: {
    headless: true,
    baseURL: DEV_SERVER_URL,
    ignoreHTTPSErrors: true,
    video: 'off',
    // Capture a trace + screenshot on failure in CI. `on-first-retry` never
    // fired here because retries are 0, so CI e2e failures used to ship no
    // trace at all — the single biggest e2e triage tax. `retain-on-failure`
    // does not need retries and does not mask flakes.
    screenshot: process.env.CI ? 'only-on-failure' : 'off',
    trace: process.env.CI ? 'retain-on-failure' : 'off',
    viewport: { width: 1440, height: 900 },
  },
  projects: [
    {
      name: 'e2e',
      testIgnore: ['**/*.visual.spec.ts', NESTED_AGENT_WORKTREES],
      // Play into a fake output stream, never the real sound card. CI's Linux
      // runners have no audio device and already fall back to one; on a Mac the
      // default opens the built-in speaker, so every local run played test audio
      // aloud and the playback specs (whose clocks follow the device) failed
      // whenever another app held or switched it. The fake stream still advances
      // AudioContext.currentTime in real time.
      use: {
        ...(LOCAL_HARDWARE_GL ? { channel: 'chromium' } : {}),
        launchOptions: {
          // Late mode (e2e/helpers/lateTest.ts): the page gets this long after every action.
          slowMo: Number(process.env.LABS_E2E_LATE_MS) || 0,
          args: [
            '--disable-audio-output',
            ...(LOCAL_HARDWARE_GL ? HARDWARE_GL_ARGS : []),
          ],
        },
      },
    },
    {
      name: 'visual',
      testMatch: ['**/*.visual.spec.ts'],
      // Font/glyph stabilization waits can take 15-22s each on cold CI; the
      // default 30s budget was routinely tight. Flakes still get fixed, not retried.
      timeout: 60_000,
      use: {
        browserName: 'chromium',
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
        timezoneId: 'UTC',
        reducedMotion: 'reduce',
      },
    },
    ...(process.env.VISUAL_MULTI_BROWSER === 'true'
      ? [
          {
            name: 'visual-firefox',
            testMatch: ['**/*.visual.spec.ts'],
            timeout: 60_000,
            use: {
              browserName: 'firefox' as const,
              viewport: { width: 1440, height: 900 },
              deviceScaleFactor: 1,
              timezoneId: 'UTC',
              reducedMotion: 'reduce' as const,
            },
          },
          {
            name: 'visual-webkit',
            testMatch: ['**/*.visual.spec.ts'],
            timeout: 60_000,
            use: {
              browserName: 'webkit' as const,
              viewport: { width: 1440, height: 900 },
              deviceScaleFactor: 1,
              timezoneId: 'UTC',
              reducedMotion: 'reduce' as const,
            },
          },
        ]
      : []),
  ],
  snapshotPathTemplate: '{testDir}/{testFilePath}-snapshots/{arg}{ext}',
  // LABS_E2E_PREVIEW=1 serves a production build via `vite preview` instead of the
  // dev server (pre-compiled assets, closer to CI/prod). Run `npm run build` first.
  webServer: {
    command: process.env.LABS_E2E_PREVIEW
      ? `vite preview --host 127.0.0.1 --strictPort --port=${DEV_SERVER_PORT}`
      : `vite --open=false --strictPort --port=${DEV_SERVER_PORT}${PICTURES_SERVE ? ' --config pictures.vite.config.ts' : ''}`,
    cwd: PICTURES_SERVE,
    url: DEV_SERVER_URL,
    // A production-build run must start its own `vite preview`. Reusing a dev server already on
    // the port would test the dev bundle and pass. With reuse off, a busy port fails loudly.
    reuseExistingServer: !process.env.CI && !process.env.LABS_E2E_PREVIEW,
    stderr: 'pipe',
    stdout: 'pipe',
    timeout: 60_000,
    // Let the server stop by itself. Killed outright it leaves Vite's one-server-per-project lock
    // behind, and the next browser run on this checkout can fail to start.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
  },
});
