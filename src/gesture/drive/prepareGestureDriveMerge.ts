import type { GestureDriveEnvelopeV1 } from './gestureDriveEnvelope';
import type { GestureDriveMergeOptions } from './gestureDriveMerge';
import { GESTURE_TOMBSTONES, removedFolders, removedPhotos } from './gestureDriveTombstones';

/** Union remote tombstones into local storage, then build merge filter sets. */
export function prepareGestureDriveMerge(envelope: GestureDriveEnvelopeV1 | null): GestureDriveMergeOptions {
  if (envelope) GESTURE_TOMBSTONES.forEach((store) => store.mergeEnvelope(envelope));
  return { tombstonedFolderIds: removedFolders.goneIds(), tombstonedFileIds: removedPhotos.goneIds() };
}
