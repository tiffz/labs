import type { SongKey } from '../../shared/music/songKeyFormat';
import type { SongSection } from '../../shared/music/songSections';
import type { TimeSignature } from '../../shared/rhythm/types';
import { cloneSectionsSnapshot } from './sectionSnapshot';

export type WordsDocumentSnapshot = {
  sections: SongSection[];
  songKey: SongKey;
  /** Templates belong to a meter, so the two change and come back together. */
  timeSignature: TimeSignature;
  bpm?: number;
};

export function cloneWordsDocumentSnapshot(
  snapshot: WordsDocumentSnapshot
): WordsDocumentSnapshot {
  return {
    sections: cloneSectionsSnapshot(snapshot.sections),
    songKey: snapshot.songKey,
    timeSignature: snapshot.timeSignature,
    ...(snapshot.bpm === undefined ? {} : { bpm: snapshot.bpm }),
  };
}
