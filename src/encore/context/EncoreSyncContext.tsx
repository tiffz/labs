import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { encoreDb, getLibraryState, type OpenQuestion } from '../db/encoreDb';
import { answerQuestions as answerInLibrary, type QuestionAnswer } from '../db/libraryWrites';
import { syncRepertoire, type RepertoireSyncOptions, type RepertoireSyncResult } from '../drive/repertoireSync';
import {
  isShardedSyncEnabled,
  migrateMonolithicToShardedIfNeeded,
  pushDirtyShards,
} from '../drive/repertoireSharded';
import { withinTime } from '../drive/withinTime';
import {
  pullChangedOriginalsShards,
  pushOriginalsDirtyShards,
} from '../originals/drive/originalsSharded';
import { afterPaint } from '../../shared/utils/afterPaint';
import { useEncoreAuth } from './EncoreAuthContext';
import { useEncoreBlockingJobs } from './EncoreBlockingJobContext';
import { useEncoreLibraryReady } from './EncoreLibraryContext';
import {
  EncoreSyncContext,
  type EncoreNotice,
  type EncoreSyncContextValue,
  type SyncUiState,
} from './encoreSyncContextStore';
import { placeOf, useOpenQuestions } from './useOpenQuestions';

/** Coming back to the app syncs again, unless the last sync ended just now. */
const FRESH_MS = 60_000;

/** For one call that sends or reads originals. A new device reads all of them. */
const ORIGINALS_TIME_LIMIT_MS = 120_000;

/** `isFull` is the sync that a person can see: it shows "Syncing…", and it asks what is open. */
type Run = { isFull: boolean; readsOriginals?: boolean } & Pick<RepertoireSyncOptions, 'answer'>;
const FULL: Run = { isFull: true, readsOriginals: true };
const SMALL_SAVE: Run = { isFull: false };
/** It reads no originals: an open page of an original does not follow what a sync brings in. */
const LOOK_AGAIN: Run = { isFull: true };

function waitForIdle(timeoutMs = 1200): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => resolve(), { timeout: timeoutMs });
      return;
    }
    window.setTimeout(resolve, Math.min(timeoutMs, 400));
  });
}

function mergeText({ localOnlyCount, remoteOnlyCount }: NonNullable<RepertoireSyncResult['autoMerged']>): string {
  return `Merged ${localOnlyCount} from this device + ${remoteOnlyCount} from Drive.`;
}

/** Something was deleted here, and is back. */
function keptText([first, ...others]: string[]): string {
  return `Kept ${first}${others.length > 0 ? ` and ${others.length} more` : ''}: changed on another device.`;
}

/** What a browser or Drive says about a failure tells nobody what to do. */
function plainWords(error: string): string {
  if (/failed to fetch|load failed|networkerror/i.test(error)) return 'No connection. Encore will sync when you are back online.';
  const status = /^Drive .*?\((\d{3})\)/.exec(error)?.[1];
  if (!status) return error;
  if (status === '401') return 'Your Google session ended. Sign in again.';
  if (status === '403' && /quota/i.test(error)) return 'Your Google Drive is full. Free some space there, then retry.';
  if (status === '403' && !/rate limit/i.test(error)) return 'Google does not let Encore use your Drive. Sign in again.';
  return 'Google Drive has a problem right now. Retry in a moment.';
}

/** How the last sync went, and the token that it used. */
type Outcome = { token: string | null; isSyncing?: boolean } & Pick<RepertoireSyncResult, 'error' | 'ask'>;
const NO_OUTCOME: Outcome = { token: null };
const NOT_ASKING: readonly string[] = [];

/**
 * A question takes the focus, so whatever somebody types on would go nowhere. And it opens below any dialog
 * that is open already, where nobody sees it. Only the account menu makes room for it.
 */
const isSomebodyBusy = () =>
  document.activeElement?.matches(
    'textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"])',
  ) || document.querySelector('.MuiModal-root:not([aria-hidden="true"]):not(#encore-account-menu)') !== null;

/** Drive's value belongs to what somebody put off: when that changes, it is a new question. */
const keyOf = (question: OpenQuestion) => placeOf(question) + JSON.stringify(question.others[0]);

export function EncoreSyncProvider({ children }: { children: ReactNode }): ReactElement {
  const { googleAccessToken, googleEmail } = useEncoreAuth();
  const libraryReady = useEncoreLibraryReady();
  const { withBlockingJob } = useEncoreBlockingJobs();
  const questions = useOpenQuestions();

  const [outcome, setOutcome] = useState(NO_OUTCOME);
  // What the last sign-in left behind is not about this one.
  const { isSyncing, error, ask } = outcome.token === googleAccessToken ? outcome : NO_OUTCOME;
  /** What the dialog was opened for: the places of questions, or the `ask`. */
  const [asking, setAsking] = useState(NOT_ASKING);
  const isAskingRef = useRef(false);
  const [notice, showNotice] = useState<EncoreNotice | null>(null);
  // An old tab closes the database for an update by itself, unless the browser has put that tab to sleep.
  useEffect(() => {
    const onBlocked = () => {
      const text = 'Encore was updated. Close its other tabs on this device to open your library.';
      showNotice({ text, severity: 'warning', stays: true });
      void encoreDb.open().then(() => showNotice(null));
    };
    encoreDb.on('blocked', onBlocked);
    encoreDb.open().catch(() => {
      const text = 'Encore cannot open your library. Free some space on this device, then reload.';
      showNotice({ text, severity: 'warning', stays: true });
    });
    return () => encoreDb.on('blocked').unsubscribe(onBlocked);
  }, []);

  const authRef = useRef({ token: googleAccessToken, email: googleEmail });
  authRef.current = { token: googleAccessToken, email: googleEmail };
  const putOffRef = useRef(new Set<string>());
  const lastEndRef = useRef(0);
  const queueRef = useRef<{ token: string; last: Promise<void>; waiting?: Run }>({ token: '', last: Promise.resolve() });
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const run = useCallback(async (token: string, { isFull, readsOriginals, answer }: Run): Promise<void> => {
    const isCurrent = () => authRef.current.token === token;
    if (!isCurrent()) return;
    if (isFull) setOutcome((last) => ({ ...(last.token === token ? last : {}), token, isSyncing: true }));
    let result: RepertoireSyncResult = { ok: false };
    let open: OpenQuestion[] = [];
    try {
      if (isShardedSyncEnabled()) {
        // A safety net beside the one file: a bad shard write does not strand an edit here.
        await migrateMonolithicToShardedIfNeeded(token);
        await pushDirtyShards(token);
      }
      result = await syncRepertoire(token, { isCurrent, account: authRef.current.email, answer });
      if (isFull) open = (await getLibraryState()).questions;
      // Push before pull. A locally-created original must reach the manifest before the pull can judge it;
      // the reverse order was half of the P0 that deleted unpushed originals.
      if (result.ok && isCurrent()) {
        await withinTime(ORIGINALS_TIME_LIMIT_MS, (signal) => pushOriginalsDirtyShards(token, signal));
      }
      if (result.ok && readsOriginals && isCurrent()) {
        await withinTime(ORIGINALS_TIME_LIMIT_MS, (signal) => pullChangedOriginalsShards(token, { signal }));
      }
    } catch (e) {
      result = { ...result, ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    if (!isCurrent()) return;
    lastEndRef.current = Date.now();
    // A sync that failed did not look, so what the one before asked still stands.
    setOutcome((last) => ({ token, error: result.error, ask: result.error && last.token === token ? last.ask : result.ask }));
    if (result.kept) showNotice({ text: keptText(result.kept), severity: 'info' });
    // Nobody is asked in the middle of an edit. The menu says that something waits, and the next full sync asks.
    if (!isFull) return;
    const putOff = putOffRef.current;
    const toAsk = open.filter((question) => !putOff.has(keyOf(question))).map(placeOf);
    if (!isAskingRef.current && isSomebodyBusy()) setAsking(NOT_ASKING);
    else setAsking(result.ask && !putOff.has(result.ask) ? [result.ask, ...toAsk] : toAsk);
    if (result.autoMerged && !result.kept) showNotice({ text: mergeText(result.autoMerged), severity: 'success' });
  }, []);

  /** Sync after whatever is under way. Requests that wait for the same moment share one sync. */
  const requestSync = useCallback(
    (wanted: Run): Promise<void> => {
      const { token } = authRef.current;
      if (!token) return Promise.resolve();
      // A new sign-in does not wait for what the one before left under way. That stops by itself.
      if (queueRef.current.token !== token) queueRef.current = { token, last: Promise.resolve() };
      const queue = queueRef.current;
      if (queue.waiting) {
        queue.waiting.isFull ||= wanted.isFull;
        queue.waiting.readsOriginals ||= wanted.readsOriginals;
        queue.waiting.answer ??= wanted.answer;
        return queue.last;
      }
      const next = { ...wanted };
      queue.waiting = next;
      // One sync that fails does not stop those after it.
      queue.last = queue.last.catch(() => {}).then(() => {
        queue.waiting = undefined;
        return withBlockingJob('Syncing with Google Drive…', () => run(token, next), { silent: true });
      });
      return queue.last;
    },
    [run, withBlockingJob],
  );

  const retryDriveSync = useCallback(() => {
    putOffRef.current.clear();
    return requestSync(FULL);
  }, [requestSync]);

  const scheduleBackgroundSync = useCallback(() => {
    if (!authRef.current.token) return;
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = undefined;
      void requestSync(SMALL_SAVE);
    }, 500);
  }, [requestSync]);

  useEffect(() => {
    if (!googleAccessToken || !libraryReady) return;
    let isLeft = false;
    void (async () => {
      await afterPaint();
      await waitForIdle();
      if (!isLeft) await requestSync(FULL);
    })();
    return () => {
      isLeft = true;
      clearTimeout(debounceRef.current);
      debounceRef.current = undefined;
    };
  }, [googleAccessToken, libraryReady, requestSync]);

  /**
   * A tab that is hidden may never run again, so what waits for the debounce goes at once. A tab that is
   * shown or online again looks at what the other devices did, and sends what it could not send.
   */
  useEffect(() => {
    const flush = () => {
      if (debounceRef.current === undefined) return;
      clearTimeout(debounceRef.current);
      debounceRef.current = undefined;
      void requestSync(SMALL_SAVE);
    };
    const syncAgain = () => void requestSync(LOOK_AGAIN);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
      else if (Date.now() - lastEndRef.current > FRESH_MS) syncAgain();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    window.addEventListener('online', syncAgain);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('online', syncAgain);
    };
  }, [requestSync]);

  const answerQuestions = useCallback(
    async (answers: QuestionAnswer[]) => {
      await answerInLibrary(answers);
      await requestSync(SMALL_SAVE);
    },
    [requestSync],
  );

  const agree = useCallback(() => {
    setAsking(NOT_ASKING);
    void requestSync({ ...FULL, answer: ask === 'another account' ? 'add to this account' : 'replace the file' });
  }, [ask, requestSync]);

  const decideLater = useCallback(() => {
    for (const { question } of questions) putOffRef.current.add(keyOf(question));
    if (ask) putOffRef.current.add(ask);
    setAsking(NOT_ASKING);
  }, [ask, questions]);

  const isAsking =
    (ask !== undefined && asking.includes(ask)) || questions.some(({ question }) => asking.includes(placeOf(question)));
  // Once all is answered, what comes up later at the same place, in the middle of an edit, is a new question.
  const [wasAsking, setWasAsking] = useState(false);
  if (isAsking !== wasAsking) {
    setWasAsking(isAsking);
    if (!isAsking) setAsking(NOT_ASKING);
  }
  useEffect(() => {
    isAskingRef.current = isAsking;
  }, [isAsking]);
  const syncState: SyncUiState = isSyncing
    ? 'syncing'
    : error
      ? 'error'
      : isAsking
        ? 'conflict'
        : ask || questions.length > 0
          ? 'deferred'
          : 'idle';

  const value = useMemo<EncoreSyncContextValue>(
    () => ({
      syncState,
      syncMessage: error ? plainWords(error) : null,
      retryDriveSync,
      scheduleBackgroundSync,
      questions,
      answerQuestions,
      ask: ask ?? null,
      agree,
      isAsking,
      decideLater,
      notice,
      showNotice,
    }),
    [
      syncState,
      error,
      retryDriveSync,
      scheduleBackgroundSync,
      questions,
      answerQuestions,
      ask,
      agree,
      isAsking,
      decideLater,
      notice,
    ],
  );

  return <EncoreSyncContext.Provider value={value}>{children}</EncoreSyncContext.Provider>;
}
