import { createContext } from 'react';
import type { QuestionAnswer } from '../db/libraryWrites';
import type { RepertoireSyncResult } from '../drive/repertoireSync';
import type { ShownQuestion } from './useOpenQuestions';

/**
 * `conflict`: a dialog asks about something. `deferred`: something is open and nobody is being asked, after
 * "Decide later" or when a small save met it. Then not everything here is on Drive, so the account menu
 * must not say "Backed up".
 */
export type SyncUiState = 'idle' | 'syncing' | 'error' | 'conflict' | 'deferred';

/** One line at the bottom of the screen. */
export interface EncoreNotice {
  text: string;
  severity: 'success' | 'info' | 'warning';
  /** It says what to do before the app can go on, so it does not leave by itself. */
  stays?: boolean;
}

/** Drive sync state, what only a person can decide, and the debounced background push. */
export type EncoreSyncContextValue = {
  syncState: SyncUiState;
  /** Why the last sync failed. */
  syncMessage: string | null;
  /** Sync now, and ask again about what was put off. No-op when not signed in. */
  retryDriveSync: () => Promise<void>;
  /** Debounced silent push. Coalesces rapid local writes. */
  scheduleBackgroundSync: () => void;
  /** Every field that this device and Drive hold differently. */
  questions: ShownQuestion[];
  /** An answer to a value that has changed since the dialog showed it does nothing: that question stays open. */
  answerQuestions: (answers: QuestionAnswer[]) => Promise<void>;
  /** What stopped the last sync before it changed anything. */
  ask: RepertoireSyncResult['ask'] | null;
  /** Go on: replace the file that cannot be read, or add the songs to this account. */
  agree: () => void;
  /** True while a dialog should ask about `ask`, or else about `questions`. */
  isAsking: boolean;
  decideLater: () => void;
  notice: EncoreNotice | null;
  showNotice: (notice: EncoreNotice | null) => void;
};

/**
 * HMR-stable context identity. Vite Fast Refresh can re-evaluate `createContext` while an older
 * `useEncoreSync` module still holds the previous object — which surfaces as
 * "useEncoreSync outside EncoreSyncProvider" even though the provider is mounted.
 * Pinning on `globalThis` keeps one identity across hot updates.
 */
const HMR_KEY = '__labsEncoreSyncContext' as const;

type GlobalWithSyncCtx = typeof globalThis & {
  [HMR_KEY]?: ReturnType<typeof createContext<EncoreSyncContextValue | null>>;
};

const g = globalThis as GlobalWithSyncCtx;

export const EncoreSyncContext =
  g[HMR_KEY] ?? createContext<EncoreSyncContextValue | null>(null);

g[HMR_KEY] = EncoreSyncContext;
