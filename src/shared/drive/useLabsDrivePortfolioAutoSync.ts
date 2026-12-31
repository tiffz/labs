import { useCallback, useEffect, useRef } from 'react';
import {
  LABS_DRIVE_AUTO_PULL_INTERVAL_MS,
  LABS_DRIVE_AUTO_PULL_MIN_INTERVAL_MS,
  LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS,
  LABS_DRIVE_AUTO_PUSH_MIN_INTERVAL_MS,
  labsDriveAutoSyncBackoffMs,
} from './labsDrivePortfolioBackupConstants';
import { formatLabsDriveSyncError } from './labsDriveSyncMessages';
import { LabsDriveRemoteNeedsReviewError } from './labsDriveWriteBaseline';

function needsPushStorageKey(persistKey: string): string {
  return `labs_drive_needs_push_${persistKey}`;
}

/** True while this browser holds an edit that no push has sent. */
export function readPersistedNeedsPush(persistKey: string | undefined): boolean {
  if (!persistKey) return false;
  try {
    return localStorage.getItem(needsPushStorageKey(persistKey)) === '1';
  } catch {
    return false;
  }
}

function writePersistedNeedsPush(persistKey: string | undefined, needsPush: boolean): void {
  if (!persistKey) return;
  try {
    if (needsPush) {
      localStorage.setItem(needsPushStorageKey(persistKey), '1');
    } else {
      localStorage.removeItem(needsPushStorageKey(persistKey));
    }
  } catch {
    /* storage unavailable — flag stays session-only */
  }
}

export type LabsDrivePortfolioLocalChangeEvent = {
  /** The change bus reported this without its own debounce (bulk import, delete, undo). */
  immediate?: boolean;
};

export type UseLabsDrivePortfolioAutoSyncOptions = {
  enabled: boolean;
  /** False before the first pull, and while a sync question waits for an answer. */
  allowAutoPush: () => boolean;
  pullFromDriveAndMerge: (opts?: { silent?: boolean }) => Promise<unknown>;
  /** Send what Drive lacks. Must write nothing when it lacks nothing: this runs after every pull. */
  flushDriveWrite: (opts?: { silent?: boolean }) => Promise<unknown>;
  /** Return true while a sync or a blocking job runs. A push that falls due then waits for it. */
  isMergeInProgress: () => boolean;
  onAutoPullError: (message: string) => void;
  onAutoPushError: (message: string) => void;
  /** Sync works again. `message` is the last error reported; take it down if it still shows. */
  onAutoSyncRecovered?: (message: string) => void;
  /** When true, skip silent auto-pull (e.g. active practice session). */
  shouldDeferAutoPull?: () => boolean;
  /**
   * Subscribe to local data changes; call `onChange` for every user edit, including one made during
   * a push. Leave out the writes a merge makes, or each pull starts a push.
   */
  subscribeLocalChanges: (onChange: (event?: LabsDrivePortfolioLocalChangeEvent) => void) => () => void;
  /**
   * Per-app key (e.g. Drive app folder name) for persisting the "needs push" flag
   * in localStorage. Without it the flag is in-memory only and dies on tab kill,
   * so edits made right before closing the tab never reach Drive.
   */
  persistKey?: string;
};

/**
 * Shared session lifecycle for portfolio Drive backup apps:
 * - Silent auto-pull on session start, periodically while visible, and on tab focus
 * - Debounced auto-push after local edits (gated by allowAutoPush)
 */
export function useLabsDrivePortfolioAutoSync(options: UseLabsDrivePortfolioAutoSyncOptions): {
  notifyAutoPushCompleted: () => void;
  /** Report a local change that `subscribeLocalChanges` leaves out. */
  scheduleAutoPush: () => void;
  /** Call when a pull the person started succeeds, or they answer a question: retry without waiting. */
  resumeAutoPush: () => void;
} {
  const {
    enabled,
    allowAutoPush,
    pullFromDriveAndMerge,
    flushDriveWrite,
    isMergeInProgress,
    onAutoPullError,
    onAutoPushError,
    onAutoSyncRecovered,
    shouldDeferAutoPull,
    subscribeLocalChanges,
    persistKey,
  } = options;

  const autoPullStartedRef = useRef(false);
  const autoPushTimerRef = useRef<number | null>(null);
  const autoPushInFlightRef = useRef(false);
  /** True from an edit until the push that sends it starts. The next pull flushes what is left.
   * Seeded from localStorage so a killed tab's unsent edits still push next session. */
  const pendingPushRef = useRef(readPersistedNeedsPush(persistKey));
  const lastAutoPushAtRef = useRef(0);
  const lastAutoPullAtRef = useRef(0);
  /** Consecutive auto-push / auto-pull failures for exponential backoff. */
  const pushFailureCountRef = useRef(0);
  const pullFailureCountRef = useRef(0);
  const pushBackoffUntilRef = useRef(0);
  const pullBackoffUntilRef = useRef(0);
  const periodicPullTimerRef = useRef<number | null>(null);
  const visibilityPullTimerRef = useRef<number | null>(null);
  const pullInFlightRef = useRef(false);
  const subscribedRef = useRef(false);
  const requestPushRef = useRef(() => {});

  const pullRef = useRef(pullFromDriveAndMerge);
  pullRef.current = pullFromDriveAndMerge;
  const flushRef = useRef(flushDriveWrite);
  flushRef.current = flushDriveWrite;
  const allowPushRef = useRef(allowAutoPush);
  allowPushRef.current = allowAutoPush;
  const mergeBusyRef = useRef(isMergeInProgress);
  mergeBusyRef.current = isMergeInProgress;
  const deferPullRef = useRef(shouldDeferAutoPull);
  deferPullRef.current = shouldDeferAutoPull;
  const onAutoPullErrorRef = useRef(onAutoPullError);
  onAutoPullErrorRef.current = onAutoPullError;
  const onAutoPushErrorRef = useRef(onAutoPushError);
  onAutoPushErrorRef.current = onAutoPushError;
  const onRecoveredRef = useRef(onAutoSyncRecovered);
  useEffect(() => {
    onRecoveredRef.current = onAutoSyncRecovered;
  });
  const lastErrorRef = useRef<string | null>(null);
  // Callers pass a new function on every render. Subscribing again each time would cancel the
  // waiting push, so subscribe once per enabled session.
  const subscribeRef = useRef(subscribeLocalChanges);
  useEffect(() => {
    subscribeRef.current = subscribeLocalChanges;
  });

  const cancelPushTimer = useCallback(() => {
    if (autoPushTimerRef.current != null) window.clearInterval(autoPushTimerRef.current);
    autoPushTimerRef.current = null;
  }, []);

  /** Push what is pending, or leave the timer running to try again when nothing blocks the push. */
  const startAutoPush = useCallback(() => {
    if (!subscribedRef.current || !allowPushRef.current()) return;
    if (autoPushInFlightRef.current || mergeBusyRef.current()) return;
    if (Date.now() < pushBackoffUntilRef.current) return;
    cancelPushTimer();
    pendingPushRef.current = false;
    autoPushInFlightRef.current = true;
    void (async () => {
      try {
        await flushRef.current({ silent: true });
        lastAutoPushAtRef.current = Date.now();
        pushFailureCountRef.current = 0;
        pushBackoffUntilRef.current = 0;
        if (lastErrorRef.current) onRecoveredRef.current?.(lastErrorRef.current);
        lastErrorRef.current = null;
        // An edit made during this push may not be in it.
        if (!pendingPushRef.current) writePersistedNeedsPush(persistKey, false);
      } catch (e) {
        requestPushRef.current();
        // Not a failure: the push met a question for the person, and waits for the answer.
        if (e instanceof LabsDriveRemoteNeedsReviewError) return;
        pushFailureCountRef.current += 1;
        pushBackoffUntilRef.current =
          Date.now() + labsDriveAutoSyncBackoffMs(pushFailureCountRef.current);
        lastErrorRef.current = formatLabsDriveSyncError(e, 'auto-push');
        onAutoPushErrorRef.current(lastErrorRef.current);
      } finally {
        autoPushInFlightRef.current = false;
      }
    })();
  }, [cancelPushTimer, persistKey]);

  const scheduleAutoPush = useCallback(() => {
    // Persist immediately: if the tab is killed during the debounce window,
    // the next session force-pushes after its first successful pull.
    pendingPushRef.current = true;
    writePersistedNeedsPush(persistKey, true);
    cancelPushTimer();
    if (!subscribedRef.current) return;
    autoPushTimerRef.current = window.setInterval(() => {
      if (Date.now() - lastAutoPushAtRef.current < LABS_DRIVE_AUTO_PUSH_MIN_INTERVAL_MS) return;
      startAutoPush();
    }, LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
  }, [cancelPushTimer, persistKey, startAutoPush]);
  useEffect(() => {
    requestPushRef.current = scheduleAutoPush;
  }, [scheduleAutoPush]);

  const resumeAutoPush = useCallback(() => {
    pushFailureCountRef.current = 0;
    pushBackoffUntilRef.current = 0;
    startAutoPush();
  }, [startAutoPush]);

  const runSilentPull = useCallback(async () => {
    // The first pull never waits: nothing is saved to Drive before it.
    if (lastAutoPullAtRef.current > 0 && deferPullRef.current?.()) return;
    if (pullInFlightRef.current || mergeBusyRef.current()) return;
    if (Date.now() < pullBackoffUntilRef.current) return;
    pullInFlightRef.current = true;
    try {
      await pullRef.current({ silent: true });
      lastAutoPullAtRef.current = Date.now();
      pullFailureCountRef.current = 0;
      pullBackoffUntilRef.current = 0;
      // Also when no edit waits: the library may hold work from before this session, such as rows
      // added while signed out. The push writes nothing when Drive already has it all.
      resumeAutoPush();
    } catch (e) {
      pullFailureCountRef.current += 1;
      pullBackoffUntilRef.current = Date.now() + labsDriveAutoSyncBackoffMs(pullFailureCountRef.current);
      lastErrorRef.current = formatLabsDriveSyncError(e, 'auto-pull');
      onAutoPullErrorRef.current(lastErrorRef.current);
    } finally {
      pullInFlightRef.current = false;
    }
  }, [resumeAutoPush]);

  useEffect(() => {
    // Signing in again starts a new session: pull, then send what waited.
    if (!enabled) autoPullStartedRef.current = false;
    if (!enabled || autoPullStartedRef.current) return;
    autoPullStartedRef.current = true;
    void runSilentPull();
  }, [enabled, runSilentPull]);

  useEffect(() => {
    if (!enabled) return;

    const scheduleVisibilityPull = () => {
      if (document.visibilityState !== 'visible') return;
      const sinceLast = Date.now() - lastAutoPullAtRef.current;
      if (sinceLast < LABS_DRIVE_AUTO_PULL_MIN_INTERVAL_MS) return;
      if (visibilityPullTimerRef.current != null) {
        window.clearTimeout(visibilityPullTimerRef.current);
      }
      visibilityPullTimerRef.current = window.setTimeout(() => {
        visibilityPullTimerRef.current = null;
        void runSilentPull();
      }, 500);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        scheduleVisibilityPull();
      }
    };

    periodicPullTimerRef.current = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const sinceLast = Date.now() - lastAutoPullAtRef.current;
      if (sinceLast < LABS_DRIVE_AUTO_PULL_MIN_INTERVAL_MS) return;
      void runSilentPull();
    }, LABS_DRIVE_AUTO_PULL_INTERVAL_MS);

    // Pushes have a timer of their own. They all wait for a pull, so one that failed, or found
    // another sync running when the app opened, gets a timer too.
    const retryTimer = window.setInterval(() => {
      if (pullFailureCountRef.current > 0 || lastAutoPullAtRef.current === 0) void runSilentPull();
    }, LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS);
    const onOnline = () => {
      pullBackoffUntilRef.current = 0;
      if (pullFailureCountRef.current > 0) void runSilentPull();
      else if (pushFailureCountRef.current > 0) resumeAutoPush();
    };

    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', scheduleVisibilityPull);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', scheduleVisibilityPull);
      window.removeEventListener('online', onOnline);
      window.clearInterval(retryTimer);
      if (periodicPullTimerRef.current != null) {
        window.clearInterval(periodicPullTimerRef.current);
        periodicPullTimerRef.current = null;
      }
      if (visibilityPullTimerRef.current != null) {
        window.clearTimeout(visibilityPullTimerRef.current);
        visibilityPullTimerRef.current = null;
      }
    };
  }, [enabled, resumeAutoPush, runSilentPull]);

  useEffect(() => {
    if (!enabled) return;
    const flushIfPending = () => {
      if (autoPushTimerRef.current != null) startAutoPush();
    };
    const onTabHide = () => {
      if (document.visibilityState === 'hidden') flushIfPending();
    };
    document.addEventListener('visibilitychange', onTabHide);
    window.addEventListener('pagehide', flushIfPending);
    return () => {
      document.removeEventListener('visibilitychange', onTabHide);
      window.removeEventListener('pagehide', flushIfPending);
    };
  }, [enabled, startAutoPush]);

  useEffect(() => {
    if (!enabled) return;
    subscribedRef.current = true;
    const unsubscribe = subscribeRef.current(() => scheduleAutoPush());
    return () => {
      subscribedRef.current = false;
      unsubscribe();
      cancelPushTimer();
    };
  }, [enabled, scheduleAutoPush, cancelPushTimer]);

  return {
    notifyAutoPushCompleted: () => {
      lastAutoPushAtRef.current = Date.now();
    },
    scheduleAutoPush,
    resumeAutoPush,
  };
}
