/**
 * Which unit test files may share one worker's setup (`isolate: false` in vite.config.ts).
 *
 * An isolated file starts from nothing: it loads the setup files and every module again. For a test of
 * plain logic that start costs several times more than the test. Files that share a worker load the
 * libraries once and our own modules afresh (src/shared/test/freshModules.ts), but one that changes a
 * global, or swaps a module, would leave it changed for the next.
 *
 * So a file shares only when its source shows none of those. A new test joins or stays out by what it
 * contains; nobody keeps a list. Anything doubtful stays isolated: that is slower, never wrong.
 */
import fs from 'node:fs';
import path from 'node:path';

/** Any of these in a test file keeps it isolated. */
const KEEPS_STATE = [
  // jsdom gives each file a page of its own.
  /@vitest-environment/,
  // Every `vi` call that outlives a test: module swaps, stubbed globals, fake clocks, spies.
  /\bvi\s*\.\s*(?:mock|doMock|unmock|doUnmock|hoisted|resetModules|stubGlobal|stubEnv|useFakeTimers|setSystemTime|spyOn)\b/,
  // Globals changed by hand.
  /\b(?:globalThis|global|window)\b/,
  /\bprocess\s*\.\s*(?:env|chdir|exitCode|on)\b/,
  /\bObject\s*\.\s*(?:defineProperty|defineProperties|assign)\s*\(/,
  /\bReflect\s*\.\s*set\b/,
  /\.prototype\b/,
  // One in-memory database per worker.
  /fake-indexeddb/,
];

/** True when nothing in this test's source can change what the next file in the worker sees. */
export function canShareSetup(source) {
  return !KEEPS_STATE.some((pattern) => pattern.test(source));
}

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.test\.(?:js|ts|jsx|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** Test files under `root` that may share setup, relative to it and sorted. */
export function listSharedSetupTests(root) {
  return walk(root, [])
    .filter((file) => canShareSetup(fs.readFileSync(file, 'utf8')))
    .map((file) => path.relative(root, file).split(path.sep).join('/'))
    .sort();
}
