import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Layer-presence fitness test (Encore) — arch-10 from `docs/ENCORE_LAUNCH_REVIEW_2026-07.md`.
 *
 * `docs/DRIVE_SYNC_DATA_LOSS_PREVENTION.md` asserts a set of data-loss defense layers for Encore. The
 * P0 data-loss incidents traced to the DOC claiming layers the CODE did not actually implement, so
 * the prose out-ran reality with zero signal. A layer that has a behavior test needs no row here: that
 * test goes red when the layer goes. This file holds the rest, by symbol presence.
 *
 * Behavior tests for the song and performance layers: `repertoireSyncCases.test.ts`,
 * `repertoireSyncHistories.test.ts`, `repertoireSync.test.ts`, `../db/libraryWrites.test.ts`,
 * `../context/EncoreActionsContext.test.tsx` and `../context/EncoreSyncContext.test.tsx`.
 */

function read(relative: string): string {
  return readFileSync(new URL(relative, import.meta.url), 'utf8');
}

const repertoireMerge = read('./encoreRepertoireMerge.ts');
const encoreDbTypes = read('../db/encoreDb.ts');
const wireTypes = read('../types.ts');
const originalsActionsContext = read('../context/EncoreOriginalsActionsContext.tsx');
const originalsSharded = read('../originals/drive/originalsSharded.ts');
const accountMenu = read('../components/EncoreAccountMenu.tsx');

describe('Drive sync data-loss layer presence (Encore)', () => {
  it('Layer: originals delete tombstones — recorded on delete, cleared on undo, consulted on pull', () => {
    // Originals live in their own table and their own pusher, so the song and performance tests do NOT
    // cover them. Without this the whole originals tombstone layer could be removed with every other
    // fitness test still green — the `single-surface-guard` class.
    expect(encoreDbTypes).toContain('deletedOriginalIds');
    expect(wireTypes).toContain('deletedOriginalIds');
    expect(originalsActionsContext).toContain('recordDeletedOriginalIds');
    expect(originalsActionsContext).toContain('clearDeletedOriginalIds');
    // The pull must DELETE only on a tombstone. Manifest absence cannot distinguish "deleted on a
    // peer" from "created here and not pushed yet" — assuming it deleted the user's songwriting.
    expect(originalsSharded).toContain('deletedOriginalIds');
    expect(originalsSharded).not.toMatch(/if \(!manifestIds\.has\(id\)\)/);
    // ...and must propagate the delete so the shard + manifest entry go with it.
    expect(originalsSharded).toMatch(/markDirtyRow\('original', row\.id, 'delete'\)/);
  });

  it('Layer: content-aware merge — SONG + PERFORMANCE merge policies are compile-enforced', () => {
    expect(repertoireMerge).toMatch(/SONG_MERGE_POLICY[\s\S]*satisfies Record<keyof EncoreSong, MergePolicy>/);
    expect(repertoireMerge).toMatch(
      /PERFORMANCE_MERGE_POLICY[\s\S]*satisfies Record<keyof EncorePerformance, MergePolicy>/,
    );
    // The performance policy must union videos (the P0-3 fix), not drop them via whole-row LWW.
    expect(repertoireMerge).toMatch(/videos:\s*'union-by-id'/);
  });

  it('Layer: a dismissed conflict reads "Not backed up" in the account menu (S4)', () => {
    // `EncoreSyncContext.test.tsx` checks that dismissing sets the `deferred` state.
    expect(accountMenu).toContain("syncState === 'deferred'");
    expect(accountMenu).toContain('Not backed up');
  });
});
