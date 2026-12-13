import { defineConfig } from 'vitest/config';

/**
 * Worker tests run in plain Node (WebCrypto, fetch, Request and streams all exist in Node 20+).
 * The repo-root vitest config has `root: 'src'` and never sees these files — run them with
 * `npm run test:crash-beacon`. The Durable Object itself needs workerd: scripts/crashBeaconE2e.mjs.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
