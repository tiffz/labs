import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { COMPONENT_SIZE_THRESHOLD, findNewOversizedFiles, scanComponentSizes } from '../../scripts/check-component-size.mjs';

/**
 * Per-file size guard. The 600-line decomposition standard
 * (docs/COMPONENT_DECOMPOSITION_PATTERN.md) had NO enforcement, so oversized files
 * monotonically regrew.
 *
 * **Two-part policy (advisory per-file, hard for new files):**
 * - **HARD:** a **new** source file must be <= THRESHOLD lines — prevents new god-files.
 * - **ADVISORY:** growth of already-baselined oversized files is *reported, not blocked*.
 *   A raw per-file line freeze taxed legitimate growth (a P0 data-loss fix was blocked by it)
 *   and rewarded artificial splits (extract-a-helper-just-to-pass hurts leanness). Line count
 *   is a poor proxy for complexity; per-unit complexity + the no-new-god-file gate are the real
 *   leanness signals. The baseline is now a watch-list, not a freeze. (Owner decision 2026-07-23;
 *   the follow-up is complexity/function-length lint rules — see PROCESS_BACKLOG.)
 * Generated data files are exempt.
 */
const THRESHOLD = COMPONENT_SIZE_THRESHOLD;
const REPO_ROOT = resolve(__dirname, '../..');
const sizes: Map<string, number> = scanComponentSizes(REPO_ROOT);
const base = JSON.parse(
  readFileSync(join(REPO_ROOT, 'src/shared/componentSizeBaseline.json'), 'utf8'),
) as Record<string, number>;

describe('per-file size ratchet', () => {
  it('no NEW source file exceeds the 600-line decomposition threshold', () => {
    const offenders: string[] = findNewOversizedFiles(sizes, base, THRESHOLD);
    expect(
      offenders,
      `New file(s) over ${THRESHOLD} lines. Decompose (COMPONENT_DECOMPOSITION_PATTERN.md), ` +
        `do NOT add to componentSizeBaseline.json:\n  ${offenders.join('\n  ')}`,
    ).toEqual([]);
  });

  it('reports growth/shrinkage of baselined oversized files (ADVISORY — never fails)', () => {
    const grew = Object.entries(base)
      .filter(([rel, was]) => sizes.has(rel) && (sizes.get(rel) as number) > was)
      .map(([rel, was]) => `${rel}: ${was} -> ${sizes.get(rel)}`);
    const nowUnderThreshold = Object.keys(base).filter(
      (rel) => !sizes.has(rel) || (sizes.get(rel) as number) <= THRESHOLD,
    );
    if (grew.length > 0) {
      console.warn(
        `[size-advisory] baselined oversized files grew (decompose when practical; not blocking):\n  ${grew.join('\n  ')}`,
      );
    }
    if (nowUnderThreshold.length > 0) {
      console.warn(
        `[size-advisory] baselined files now <= ${THRESHOLD} — trim componentSizeBaseline.json:\n  ${nowUnderThreshold.join('\n  ')}`,
      );
    }
    // Non-blocking by design: the only hard size gate is the NEW-file cap above.
    expect(Array.isArray(grew)).toBe(true);
  });
});
