import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  getProsodyDictionaryStatus,
  loadProsodyDictionary,
  subscribeToProsodyDictionary,
} from '../utils/prosodyDictionary';
import { lyricsAwaitDictionary } from '../utils/prosodyEngine';
import type { EffectiveSection } from '../utils/wordsSectionPlans';

/**
 * `loading` and `failed` mean a lyric has a word only the full dictionary knows, so the song has no
 * rhythm yet: nothing to draw, play, export or save.
 */
export type SongRhythmStatus = 'ready' | 'loading' | 'failed';

/**
 * Loads the dictionary once the app is on screen, and says whether this song can have its rhythm. A
 * song that already has it does not render again when the dictionary lands.
 */
export function useSongRhythmStatus(sections: EffectiveSection[]): SongRhythmStatus {
  useEffect(() => {
    void loadProsodyDictionary();
  }, []);
  const getStatus = useCallback((): SongRhythmStatus => {
    const dictionaryStatus = getProsodyDictionaryStatus();
    if (dictionaryStatus === 'ready') return 'ready';
    const isWaiting = sections.some((section) => lyricsAwaitDictionary(section.effectiveLyrics));
    return isWaiting ? dictionaryStatus : 'ready';
  }, [sections]);
  return useSyncExternalStore(subscribeToProsodyDictionary, getStatus);
}
