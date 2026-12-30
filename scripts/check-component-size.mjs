#!/usr/bin/env node
/**
 * Fast 600-line new-file size ratchet (shared with `src/shared/componentSizeGuardrails.test.ts`).
 *
 * Wired into `npm run verify:quick` so oversized new files are caught in ~0.1s before commit,
 * not during the pre-commit Vitest hook (docs/PROCESS_BACKLOG.md).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const COMPONENT_SIZE_THRESHOLD = 600;
export const COMPONENT_SIZE_EXEMPT =
  /(?:\.test\.|\.stories\.|generatedSharedCatalog|atlasMeshRegistry)|\.d\.ts$/;

function walkTs(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTs(full));
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

export function scanComponentSizes(repoRoot) {
  const src = join(repoRoot, 'src');
  const sizes = new Map();
  for (const abs of walkTs(src)) {
    const rel = abs.slice(repoRoot.length + 1);
    if (COMPONENT_SIZE_EXEMPT.test(rel)) continue;
    sizes.set(rel, readFileSync(abs, 'utf8').split('\n').length);
  }
  return sizes;
}

export function findNewOversizedFiles(sizes, baseline, threshold = COMPONENT_SIZE_THRESHOLD) {
  return [...sizes.entries()]
    .filter(([rel, n]) => n > threshold && !(rel in baseline))
    .map(([rel, n]) => `${rel} (${n} lines)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const repoRoot = resolve(fileURLToPath(import.meta.url), '../..');
  const baseline = JSON.parse(
    readFileSync(join(repoRoot, 'src/shared/componentSizeBaseline.json'), 'utf8'),
  );
  const sizes = scanComponentSizes(repoRoot);
  const offenders = findNewOversizedFiles(sizes, baseline);
  if (offenders.length > 0) {
    console.error(
      `check:component-size: new file(s) over ${COMPONENT_SIZE_THRESHOLD} lines. Decompose (docs/COMPONENT_DECOMPOSITION_PATTERN.md), do NOT add to componentSizeBaseline.json:\n  ${offenders.join('\n  ')}`,
    );
    process.exit(1);
  }
  console.log(`check:component-size: ok (${sizes.size} source files checked, 0 new files > ${COMPONENT_SIZE_THRESHOLD} lines)`);
}
