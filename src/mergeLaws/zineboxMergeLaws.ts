import { mergeZineboxSyncPayload } from '../zinebox/drive/zineboxDriveMerge';
import type { ZineboxCollection, ZineboxComic } from '../zinebox/types';
import { type Reasons, f, req, type Table, table } from './mergeLawKit';

const comic: ZineboxComic = {
  id: 'c',
  title: 'T',
  source: 'Local',
  fileId: 'c',
  coverThumbnailBase64: '',
  readStatus: 'unread',
  progressPercentage: 0,
};
const stack: ZineboxCollection = { id: 'k', name: 'Stack', itemIds: ['c'] };
const zines = (comics: ZineboxComic[], collections: ZineboxCollection[]) => ({ comics, collections });

/** The app has no screen that edits these after import, so two devices never hold rival edits. */
const NO_CLOCK: Reasons = { order: 'Comics and stacks have no clock, so each device keeps its own copy.' };

export const ZINEBOX: Table[] = [
  table<ZineboxComic>({
    name: 'Zine Box comic',
    covers: ['zinebox/drive/zineboxDriveMerge.ts'],
    base: comic,
    at: null,
    merge: (a, b) => mergeZineboxSyncPayload(zines([a], []), zines([b], [])).payload.comics[0],
    fields: {
      id: 'row key',
      title: req('a', 'b', NO_CLOCK),
      source: req('a', 'b', NO_CLOCK),
      fileId: req('a', 'b', NO_CLOCK),
      filename: f('a.pdf', 'b.pdf', NO_CLOCK),
      coverThumbnailBase64: f('a', 'b', NO_CLOCK, { empty: { value: '' } }),
      readStatus: req('unread', 'finished'),
      progressPercentage: req(0, 50),
      storageKind: f('local', 'sample', NO_CLOCK),
      driveFileId: f('a', 'b', NO_CLOCK),
      driveMediaFileId: f('a', 'b', NO_CLOCK),
      contentMd5: f('a', 'b', NO_CLOCK),
      fileSizeBytes: f(1, 2, NO_CLOCK),
      driveBackupFileId: f('a', 'b', NO_CLOCK),
      tags: f(['a'], ['b']),
    },
    deletes: [
      {
        what: 'a comic',
        comesBack: (deletedOnLocal) => {
          const [local, remote] = deletedOnLocal ? [zines([], []), zines([comic], [])] : [zines([comic], []), zines([], [])];
          return mergeZineboxSyncPayload(local, remote, { tombstoneComicIds: new Set(['c']) }).payload.comics.length > 0;
        },
      },
      {
        what: 'a comic in a stack both devices have',
        comesBack: () =>
          mergeZineboxSyncPayload(zines([], [stack]), zines([], [stack]), { tombstoneComicIds: new Set(['c']) }).payload
            .collections[0]?.itemIds.includes('c') ?? false,
        except: 'BUG: the stack keeps the deleted comic, so its count is too high.',
      },
    ],
  }),
  table<ZineboxCollection>({
    name: 'Zine Box stack',
    covers: ['zinebox/drive/zineboxDriveMerge.ts'],
    base: stack,
    at: null,
    merge: (a, b) => mergeZineboxSyncPayload(zines([], [a]), zines([], [b])).payload.collections[0],
    fields: {
      id: 'row key',
      name: req('a', 'b', NO_CLOCK),
      itemIds: req(['a'], ['b']),
      customSortOrder: f(['a'], ['b'], NO_CLOCK),
    },
    deletes: [
      {
        what: 'a stack',
        comesBack: () =>
          mergeZineboxSyncPayload(zines([], []), zines([], [stack]), { deletedStackIds: new Set(['k']) }).payload.collections
            .length > 0,
      },
      {
        what: 'a comic taken out of a stack',
        comesBack: () =>
          mergeZineboxSyncPayload(zines([], [{ ...stack, itemIds: ['d'] }]), zines([], [{ ...stack, itemIds: ['c', 'd'] }]), {
            removedStackMemberships: new Set(['k::c']),
          }).payload.collections[0].itemIds.includes('c'),
      },
    ],
  }),
];
