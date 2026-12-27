/**
 * Vitest setup: the CMU dictionary loads behind the app in the browser (see prosodyDictionary.ts).
 * Most Words tests are about the rhythm a lyric ends up with, so load it before any test module.
 * `prosodyDictionary.test.ts` resets the modules to test the time before it arrives.
 *
 * Scoped to Words. Setup files run once per TEST FILE, so loading the full CMU pronouncing
 * dictionary unconditionally cost every one of the repo's ~850 test files ~129ms for data only
 * Words uses — measured at ~9.3s across a 72-file sample, ~109s across the suite, on every commit
 * hook, push hook, and CI run.
 */
import { expect } from 'vitest';
import { loadProsodyDictionary } from '../utils/prosodyDictionary';

const testPath = expect.getState().testPath ?? '';
if (testPath.includes('/words/')) {
  await loadProsodyDictionary();
}
