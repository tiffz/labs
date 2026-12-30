/**
 * The stress of each word's syllables, from the CMU pronouncing dictionary (~530 KB raw, ~260 KB
 * gzipped). It loads behind the app, so nothing waits for it to paint. Until it arrives the engine
 * knows only the default song's words. Ask
 * `lyricsAwaitDictionary` (prosodyEngine.ts) before generating a rhythm: a word the engine does not
 * know yet looks the same to it as a word no dictionary has, and gets a guessed rhythm.
 */
import { runWithHandledChunkImport } from '../../shared/utils/labsCrashLog';
import { DEFAULT_SONG_STRESS } from './defaultSongStress';
import { readStressDictionary, type StressDictionary } from './stressDictionary';

export type ProsodyDictionaryStatus = 'loading' | 'ready' | 'failed';

/** Changes once, when the status turns `ready`. */
let stressDictionary: StressDictionary = DEFAULT_SONG_STRESS;

let status: ProsodyDictionaryStatus = 'loading';
let loadPromise: Promise<void> | null = null;
const listeners = new Set<() => void>();

function setStatus(next: ProsodyDictionaryStatus): void {
  status = next;
  listeners.forEach((listener) => listener());
}

export function getProsodyDictionaryStatus(): ProsodyDictionaryStatus {
  return status;
}

export function subscribeToProsodyDictionary(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** One digit for each syllable: 0 no stress, 1 main, 2 second. Undefined for a word we do not know. */
export function lookUpStress(word: string): string | undefined {
  return stressDictionary.get(word);
}

/** Whether a lookup of this word gives its final answer, which may be that the dictionary lacks it. */
export function isPronunciationSettled(word: string): boolean {
  return status === 'ready' || DEFAULT_SONG_STRESS.has(word);
}

/**
 * Load the full dictionary. After a failure, calling this again retries.
 *
 * A failure ends in the `failed` status, never a rejection. A production build reports a rejected
 * import to the shared crash guard, which reloads the page under someone who may be writing.
 */
export function loadProsodyDictionary(): Promise<void> {
  if (loadPromise) return loadPromise;
  if (status === 'failed') setStatus('loading');
  loadPromise = runWithHandledChunkImport(
    () => import('../data/stressDictionary.txt?raw')
  ).then(
    (mod) => {
      stressDictionary = readStressDictionary(mod.default);
      setStatus('ready');
    },
    (error: unknown) => {
      console.error('The pronunciation dictionary failed to load', error);
      loadPromise = null;
      setStatus('failed');
    }
  );
  return loadPromise;
}
