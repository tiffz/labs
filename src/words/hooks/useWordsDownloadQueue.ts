import { useCallback, useEffect, useState } from 'react';
import { loadProsodyDictionary } from '../utils/prosodyDictionary';

/**
 * The big downloads share one connection, so on a slow phone they take turns: the score draws first,
 * then the dictionary comes, then the piano. Whoever cannot wait asks for theirs at once: a song the
 * app cannot draw without the dictionary (`useSongRhythmStatus`), and Play (`useWordsChordPlayback`).
 * The piano's turn does nothing until someone has tapped, because browsers keep audio off until then.
 */
export function useWordsDownloadQueue(): { onScoreDrawn: () => void; mayLoadPiano: boolean } {
  const [isScoreDrawn, setIsScoreDrawn] = useState(false);
  const [mayLoadPiano, setMayLoadPiano] = useState(false);
  const onScoreDrawn = useCallback(() => setIsScoreDrawn(true), []);

  useEffect(() => {
    if (!isScoreDrawn) return;
    // Settles when the dictionary fails too, so the piano still gets its turn.
    let cancelled = false;
    void loadProsodyDictionary().then(() => {
      if (!cancelled) setMayLoadPiano(true);
    });
    return () => {
      cancelled = true;
    };
  }, [isScoreDrawn]);

  return { onScoreDrawn, mayLoadPiano };
}
