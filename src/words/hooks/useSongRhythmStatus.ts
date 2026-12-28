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
 * Says whether this song can have its rhythm, and loads the dictionary at once when it cannot. Any
 * other song gets the dictionary later (`useWordsDownloadQueue`), and does not render again for it.
 */
export function useSongRhythmStatus(sections: EffectiveSection[]): SongRhythmStatus {
  const getStatus = useCallback((): SongRhythmStatus => {
    const dictionaryStatus = getProsodyDictionaryStatus();
    if (dictionaryStatus === 'ready') return 'ready';
    const isWaiting = sections.some((section) => lyricsAwaitDictionary(section.effectiveLyrics));
    return isWaiting ? dictionaryStatus : 'ready';
  }, [sections]);
  const status = useSyncExternalStore(subscribeToProsodyDictionary, getStatus);
  useEffect(() => {
    if (status === 'loading') void loadProsodyDictionary();
  }, [status]);
  return status;
}
