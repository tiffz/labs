#!/usr/bin/env node
/**
 * Is the Chromium this checkout's Playwright launches on this machine? Exits 1 with the command that
 * installs it. A check that needs a browser late runs this first: three pushes failed at their last
 * step for want of one. Asks Playwright for the program, since each version needs its own build.
 */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const { registry } = createRequire(import.meta.url)('playwright-core/lib/coreBundle').registry;
// Headless Chromium is the shell. On a Mac the e2e project asks for the full one (playwright.config.ts).
const fullToo = process.platform === 'darwin' && process.env.LABS_E2E_SOFTWARE_GL !== '1';
const missing = ['chromium-headless-shell', ...(fullToo ? ['chromium'] : [])]
  .map((name) => registry.findExecutable(name).executablePath() ?? name)
  .filter((program) => !existsSync(program));

if (missing.length > 0) {
  console.error(
    `require-browser: Playwright's browser is not installed (${missing.join(', ')}).\n` +
      'Run: npx playwright install chromium',
  );
  process.exit(1);
}
