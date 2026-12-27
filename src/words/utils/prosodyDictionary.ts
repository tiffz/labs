/**
 * The CMU pronouncing dictionary (~3.6 MB raw, ~940 KB gzipped). It loads behind the app, so nothing
 * waits for it to paint. Until it arrives the engine knows only the default song's words. Ask
 * `lyricsAwaitDictionary` (prosodyEngine.ts) before generating a rhythm: a word the engine does not
 * know yet looks the same to it as a word no dictionary has, and gets a guessed rhythm.
 */
import { DEFAULT_SONG_PRONUNCIATIONS } from './defaultSongPronunciations';

export type ProsodyDictionaryStatus = 'loading' | 'ready' | 'failed';

/** Live binding: the engine reads it synchronously, and it changes once, when the status turns `ready`. */
export let prosodyDictionary: Readonly<Record<string, string>> = DEFAULT_SONG_PRONUNCIATIONS;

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

/** Whether a lookup of this word gives its final answer, which may be that the dictionary lacks it. */
export function isPronunciationSettled(word: string): boolean {
  return status === 'ready' || Object.hasOwn(DEFAULT_SONG_PRONUNCIATIONS, word);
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
  loadPromise = import('cmu-pronouncing-dictionary').then(
    (mod) => {
      prosodyDictionary = mod.dictionary;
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
