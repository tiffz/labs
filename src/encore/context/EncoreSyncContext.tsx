import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { getLibraryState, type OpenQuestion } from '../db/encoreDb';
import { answerQuestions as answerInLibrary, type QuestionAnswer } from '../db/libraryWrites';
import { syncRepertoire, type RepertoireSyncOptions, type RepertoireSyncResult } from '../drive/repertoireSync';
import {
  isShardedSyncEnabled,
  migrateMonolithicToShardedIfNeeded,
  pushDirtyShards,
} from '../drive/repertoireSharded';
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

/** `isFull` is the sync that a person can see: it shows "Syncing…", and it asks what is open. */
type Run = { isFull: boolean } & Pick<RepertoireSyncOptions, 'answer'>;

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

/** How the last sync went, and the token that it used. */
type Outcome = { token: string | null; isSyncing?: boolean } & Pick<RepertoireSyncResult, 'error' | 'ask'>;
const NO_OUTCOME: Outcome = { token: null };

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
  const [asking, setAsking] = useState<readonly string[]>([]);
  const [notice, showNotice] = useState<EncoreNotice | null>(null);

  const authRef = useRef({ token: googleAccessToken, email: googleEmail });
  authRef.current = { token: googleAccessToken, email: googleEmail };
  const putOffRef = useRef(new Set<string>());
  const lastEndRef = useRef(0);
  const queueRef = useRef<{ token: string; last: Promise<void>; waiting?: Run }>({ token: '', last: Promise.resolve() });
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const run = useCallback(async (token: string, { isFull, answer }: Run): Promise<void> => {
    const isCurrent = () => authRef.current.token === token;
    if (!isCurrent()) return;
    if (isFull) setOutcome((last) => ({ ...(last.token === token ? last : {}), token, isSyncing: true }));
    let result: RepertoireSyncResult;
    try {
      if (isShardedSyncEnabled()) {
        // A safety net beside the one file: a bad shard write does not strand an edit here.
        await migrateMonolithicToShardedIfNeeded(token);
        await pushDirtyShards(token);
      }
      result = await syncRepertoire(token, { isCurrent, account: authRef.current.email, isSmallSave: !isFull, answer });
      if (result.ok && isCurrent()) {
        // Push before pull. A locally-created original must reach the manifest before the pull can judge
        // it; the reverse order was half of the P0 that deleted unpushed originals.
        await pushOriginalsDirtyShards(token);
        if (isFull && isCurrent()) await pullChangedOriginalsShards(token);
      }
    } catch (e) {
      result = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    const open = isFull ? (await getLibraryState()).questions : [];
    if (!isCurrent()) return;
    lastEndRef.current = Date.now();
    setOutcome({ token, error: result.error, ask: result.ask });
    // A small save does not ask in the middle of an edit. The next full sync does.
    if (!isFull) return;
    const putOff = putOffRef.current;
    const toAsk = open.filter((question) => !putOff.has(keyOf(question))).map(placeOf);
    setAsking(result.ask && !putOff.has(result.ask) ? [result.ask, ...toAsk] : toAsk);
    if (result.autoMerged) showNotice({ text: mergeText(result.autoMerged), severity: 'success' });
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
        queue.waiting.answer ??= wanted.answer;
        return queue.last;
      }
      const next = { ...wanted };
      queue.waiting = next;
      queue.last = queue.last.then(() => {
        queue.waiting = undefined;
        return withBlockingJob('Syncing with Google Drive…', () => run(token, next), { silent: true });
      });
      return queue.last;
    },
    [run, withBlockingJob],
  );

  const retryDriveSync = useCallback(() => {
    putOffRef.current.clear();
    return requestSync({ isFull: true });
  }, [requestSync]);

  const scheduleBackgroundSync = useCallback(() => {
    if (!authRef.current.token) return;
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = undefined;
      void requestSync({ isFull: false });
    }, 500);
  }, [requestSync]);

  useEffect(() => {
    if (!googleAccessToken || !libraryReady) return;
    let isLeft = false;
    void (async () => {
      await afterPaint();
      await waitForIdle();
      if (!isLeft) await requestSync({ isFull: true });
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
      void requestSync({ isFull: false });
    };
    const syncAgain = () => void requestSync({ isFull: true });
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
      await requestSync({ isFull: false });
    },
    [requestSync],
  );

  const agree = useCallback(() => {
    setAsking([]);
    void requestSync({ isFull: true, answer: ask === 'another account' ? 'add to this account' : 'replace the file' });
  }, [ask, requestSync]);

  const decideLater = useCallback(() => {
    for (const { question } of questions) putOffRef.current.add(keyOf(question));
    if (ask) putOffRef.current.add(ask);
    setAsking([]);
  }, [ask, questions]);

  const isAsking =
    (ask !== undefined && asking.includes(ask)) || questions.some(({ question }) => asking.includes(placeOf(question)));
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
      syncMessage: error ?? null,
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
