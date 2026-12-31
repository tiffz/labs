import { createLabsTombstoneStore } from '../../shared/drive/labsPortfolioDriveTombstones';
import type { ZineboxCollection } from '../types';
import type { ZineboxSyncPayload } from './zineboxDriveEnvelope';

export const removedComics = createLabsTombstoneStore({
  storageKey: 'zinebox_drive_comic_tombstones_v1',
  driveList: 'deletedComicIds',
  idKey: 'id',
  max: 500,
});

export const removedStacks = createLabsTombstoneStore({
  storageKey: 'zinebox_drive_deleted_stacks_v1',
  driveList: 'deletedStackIds',
  idKey: 'id',
  max: 500,
});

/** Issues taken out of a stack, by `stackMembershipTombstoneId`. */
export const removedStackMemberships = createLabsTombstoneStore({
  storageKey: 'zinebox_drive_stack_membership_removals_v1',
  driveList: 'removedStackMemberships',
  idKey: 'id',
  max: 500,
});

export const ZINEBOX_TOMBSTONES = [removedComics, removedStacks, removedStackMemberships];

export function stackMembershipTombstoneId(stackId: string, comicId: string): string {
  return `${stackId.trim()}::${comicId.trim()}`;
}

/** Someone brought these stacks back, with the issues in them. */
export function restoreZineboxStacks(stacks: readonly ZineboxCollection[]): void {
  removedStacks.restore(stacks.map((s) => s.id));
  removedStackMemberships.restore(
    stacks.flatMap((s) => s.itemIds.map((comicId) => stackMembershipTombstoneId(s.id, comicId))),
  );
}

/** Someone brought everything in this payload back. */
export function restoreZineboxPayload(payload: ZineboxSyncPayload): void {
  removedComics.restore(payload.comics.map((c) => c.id));
  restoreZineboxStacks(payload.collections);
}

/** What the merge leaves out. */
export function zineboxGoneIds() {
  return {
    tombstoneComicIds: removedComics.goneIds(),
    deletedStackIds: removedStacks.goneIds(),
    removedStackMemberships: removedStackMemberships.goneIds(),
  };
}
