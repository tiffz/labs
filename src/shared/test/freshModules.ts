import { vi } from 'vitest';

/*
 * Files in the `shared` group run in one worker (scripts/sharedSetupTests.mjs). Forget every module of
 * ours first, so a registry or cache that the last file filled starts empty. Libraries in
 * node_modules stay loaded, which is where the time goes. Must be the first setup file, and setup
 * files must run in order: the later ones load modules that the tests then use.
 */
vi.resetModules();
