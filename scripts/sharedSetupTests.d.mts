/** Types for `sharedSetupTests.mjs`, which `vite.config.ts` imports. */

/** True when nothing in this test's source can change what the next file in the worker sees. */
export function canShareSetup(source: string): boolean;

/** Test files under `root` that may share setup, relative to it and sorted. */
export function listSharedSetupTests(root: string): string[];
