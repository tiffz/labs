// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createLabsPortfolioDriveBackup,
  LabsDriveProgressUnreadableError,
} from './createLabsPortfolioDriveBackup';
import {
  LABS_DRIVE_AUTO_SYNC_BACKOFF_BASE_MS,
  LABS_DRIVE_AUTO_SYNC_BACKOFF_MAX_MS,
  LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS,
  LABS_DRIVE_AUTO_PUSH_MIN_INTERVAL_MS,
  labsDriveAutoSyncBackoffMs,
} from './labsDrivePortfolioBackupConstants';
import { DriveHttpError } from './driveFetchErrors';
import { labsPortfolioConflictKey, type LabsPortfolioConflictAnalysis } from './labsPortfolioConflictAnalysis';
import { LabsDriveAutoPushBlockedError } from './labsDriveSyncGuard';
import { assertLabsDriveLocalUnchanged, LabsDriveRemoteNeedsReviewError } from './labsDriveWriteBaseline';
import type { LabsPortfolioDriveBackupConfig } from './labsPortfolioDriveBackupTypes';

// Stub the Drive I/O primitives so the write path is observable without OAuth/network.
const layoutMocks = vi.hoisted(() => ({
  ensureLabsDrivePortfolioProgressLayout: vi.fn(async () => ({
    appFolderId: 'app-folder',
    progressFileId: 'progress-file',
  })),
  getLabsDriveProgressFileMeta: vi.fn(async () => ({ etag: 'etag-1', modifiedTime: 't-1' })),
  isLabsDrivePortfolioProgressPlaceholder: vi.fn(() => false),
  readLabsDriveProgressJson: vi.fn(async () =>
    JSON.stringify({ exportedAt: '2026-01-01T00:00:00.000Z', items: ['cloud'] }),
  ),
  writeLabsDriveProgressJson: vi.fn<
    (
      token: string,
      fileId: string,
      body: string,
      ifMatch: string | undefined,
    ) => Promise<{ etag: string; modifiedTime: string }>
  >(async () => ({ etag: 'etag-1', modifiedTime: 't-1' })),
}));

vi.mock('./labsDrivePortfolioLayout', () => layoutMocks);
/** Signed out unless a test sets an email, so auto-sync stays off and only the test's own calls touch Drive. */
const account = vi.hoisted(() => ({ identity: null as { email: string } | null }));
vi.mock('../google/useLabsEncoreGoogleSession', () => ({
  useLabsEncoreGoogleIdentity: () => account.identity,
}));
vi.mock('../google/labsDriveTesterGate', () => ({ isEmailAllowedLabsDriveBackup: async () => true }));
vi.mock('../jobs/LabsBlockingJobContext', () => ({
  useLabsBlockingJobs: () => ({
    withBlockingJob: async (_label: string, fn: (setProgress?: unknown) => unknown) => fn(),
    startBlockingJob: () => ({ updateLabel: () => {}, end: () => {} }),
  }),
  useLabsBlockingJobsVisible: () => false,
  labsBlockingJobsActive: () => false,
}));

type TestEnvelope = { exportedAt: string; items: string[] };
type TestPayload = { items: string[] };
type TestReport = { merged: number };
type TestConflict = 'stale';

describe('createLabsPortfolioDriveBackup', () => {
  it('returns a hook factory function', () => {
    const config: LabsPortfolioDriveBackupConfig<
      TestEnvelope,
      TestPayload,
      TestReport,
      TestConflict,
      {
        driveModifiedTime: string;
        remoteExportedAt: string;
        remoteEnvelope: TestEnvelope;
        etag: string | undefined;
        progressFileId: string;
      }
    > = {
      appFolderName: 'Test App',
      ensureAccess: async () => 'token',
      signIn: async () => {},
      readLocalPayload: async () => ({ items: [] }),
      buildEnvelope: (local) => ({ exportedAt: new Date().toISOString(), items: local.items }),
      serializeEnvelope: (e) => JSON.stringify(e),
      parseEnvelope: (json) => JSON.parse(json) as TestEnvelope,
      envelopeToPayload: (e) => ({ items: e.items }),
      mergePayload: (local, remote) => ({
        payload: { items: [...new Set([...local.items, ...remote.items])] },
        report: { merged: 0 },
      }),
      formatMergeReport: () => '',
      mergeReportHasRemoteChanges: () => false,
      shouldPromptMerge: () => false,
      assessConflict: () => ({ reasons: [] }),
      buildConflictState: ({ meta, refs, remoteEnvelope }) => ({
        driveModifiedTime: meta.modifiedTime ?? '',
        remoteExportedAt: remoteEnvelope.exportedAt,
        remoteEnvelope,
        etag: meta.etag,
        progressFileId: refs.progressFileId,
      }),
      readSyncMeta: () => ({}),
      writeSyncMeta: () => {},
      subscribeLocalChanges: () => () => {},
      messages: {
        emptyPull: 'empty',
        saved: 'saved',
        silentPullChanged: 'changed',
        alreadyInSync: 'synced',
        silentSyncedPrefix: 'synced',
      },
    };

    const useBackup = createLabsPortfolioDriveBackup(config);
    expect(typeof useBackup).toBe('function');
  });
});

describe('LabsDriveProgressUnreadableError', () => {
  it('carries the parse cause and never reads like an empty cloud', () => {
    const err = new LabsDriveProgressUnreadableError(
      'Stanza',
      new Error('Unsupported Stanza backup version.'),
    );
    expect(err.message).toContain('Stanza');
    expect(err.message).toContain('Unsupported Stanza backup version.');
    expect(err.message).toContain('not overwritten');
  });
});

describe('labsDriveAutoSyncBackoffMs', () => {
  it('doubles per consecutive failure and caps at the ceiling', () => {
    expect(labsDriveAutoSyncBackoffMs(0)).toBe(0);
    expect(labsDriveAutoSyncBackoffMs(1)).toBe(LABS_DRIVE_AUTO_SYNC_BACKOFF_BASE_MS);
    expect(labsDriveAutoSyncBackoffMs(2)).toBe(LABS_DRIVE_AUTO_SYNC_BACKOFF_BASE_MS * 2);
    expect(labsDriveAutoSyncBackoffMs(3)).toBe(LABS_DRIVE_AUTO_SYNC_BACKOFF_BASE_MS * 4);
    expect(labsDriveAutoSyncBackoffMs(50)).toBe(LABS_DRIVE_AUTO_SYNC_BACKOFF_MAX_MS);
  });
});

type FlushEnvelope = { exportedAt: string; items: string[] };
type FlushPayload = { items: string[] };
type FlushReport = { merged: number };
type FlushConflictState = {
  driveModifiedTime: string;
  remoteExportedAt: string;
  remoteEnvelope: FlushEnvelope;
  etag: string | undefined;
  progressFileId: string;
  analysis?: LabsPortfolioConflictAnalysis;
};

/** Full config for exercising the real flush/pull code path (only I/O primitives are mocked). */
function makeFlushConfig(): LabsPortfolioDriveBackupConfig<
  FlushEnvelope,
  FlushPayload,
  FlushReport,
  'stale',
  FlushConflictState
> {
  return {
    appFolderName: 'Flush Test App',
    ensureAccess: vi.fn(async () => 'token'),
    signIn: vi.fn(async () => {}),
    readLocalPayload: async () => ({ items: ['local'] }),
    buildEnvelope: (local) => ({ exportedAt: '2026-02-02T00:00:00.000Z', items: local.items }),
    serializeEnvelope: (e) => JSON.stringify(e),
    parseEnvelope: (json) => JSON.parse(json) as FlushEnvelope,
    envelopeToPayload: (e) => ({ items: e.items }),
    mergePayload: (local, remote) => ({
      payload: { items: [...new Set([...local.items, ...remote.items])] },
      report: { merged: 0 },
    }),
    formatMergeReport: () => '',
    mergeReportHasRemoteChanges: () => false,
    shouldPromptMerge: () => false,
    assessConflict: () => ({ reasons: [] }),
    buildConflictState: ({ meta, refs, remoteEnvelope, analysis }) => ({
      analysis,
      driveModifiedTime: meta.modifiedTime ?? '',
      remoteExportedAt: remoteEnvelope.exportedAt,
      remoteEnvelope,
      etag: meta.etag,
      progressFileId: refs.progressFileId,
    }),
    readSyncMeta: () => ({}),
    writeSyncMeta: () => {},
    subscribeLocalChanges: () => () => {},
    messages: {
      emptyPull: 'empty',
      saved: 'saved',
      silentPullChanged: 'changed',
      alreadyInSync: 'synced',
      silentSyncedPrefix: 'synced',
    },
  };
}

describe('flushDriveWrite auto-push choke point (red-team #9/#10/#11/#18)', () => {
  beforeEach(() => {
    layoutMocks.writeLabsDriveProgressJson.mockClear();
  });

  it('rejects and performs NO write when this session never pulled and no replace token', async () => {
    const config = makeFlushConfig();
    const useBackup = createLabsPortfolioDriveBackup(config);
    const { result } = renderHook(() => useBackup({ onMergePayload: async () => {} }));

    await act(async () => {
      await expect(result.current.flushDriveWrite()).rejects.toBeInstanceOf(
        LabsDriveAutoPushBlockedError,
      );
    });

    // Fails closed BEFORE any token or write — nothing downstream ran.
    expect(config.ensureAccess).not.toHaveBeenCalled();
    expect(layoutMocks.writeLabsDriveProgressJson).not.toHaveBeenCalled();
  });

  it('writes on an intentionalReplace token even before any pull (confirmed-replace path)', async () => {
    const config = makeFlushConfig();
    const useBackup = createLabsPortfolioDriveBackup(config);
    const { result } = renderHook(() => useBackup({ onMergePayload: async () => {} }));

    await act(async () => {
      await result.current.flushDriveWrite({ intentionalReplace: true });
    });

    expect(config.ensureAccess).toHaveBeenCalled();
    expect(layoutMocks.writeLabsDriveProgressJson).toHaveBeenCalledTimes(1);
  });

  it('tells the sidecar upload whether the user confirmed a replace', async () => {
    // Lyrefly's package files carry their own write baseline. Only a confirmed replace may write
    // over versions this device never merged, so the upload has to know which write this is.
    const uploadSidecars = vi.fn(async () => {});
    const config = { ...makeFlushConfig(), uploadSidecars };
    const useBackup = createLabsPortfolioDriveBackup(config);
    const { result } = renderHook(() => useBackup({ onMergePayload: async () => {} }));

    await act(async () => {
      await result.current.flushDriveWrite({ intentionalReplace: true });
    });
    expect(uploadSidecars).toHaveBeenLastCalledWith(
      'token',
      expect.any(String),
      expect.anything(),
      expect.any(Function),
      { intentionalReplace: true },
    );

    await act(async () => {
      await result.current.retryPullFromDrive();
      await result.current.flushDriveWrite();
    });
    expect(uploadSidecars).toHaveBeenLastCalledWith(
      'token',
      expect.any(String),
      expect.anything(),
      expect.any(Function),
      { intentionalReplace: false },
    );
  });

  it('writes as before once a reconciling pull has completed (no regression)', async () => {
    const config = makeFlushConfig();
    const useBackup = createLabsPortfolioDriveBackup(config);
    const merged: FlushPayload[] = [];
    const { result } = renderHook(() =>
      useBackup({ onMergePayload: async (p) => void merged.push(p) }),
    );

    // Reconciling pull unlocks auto-push (markPullSucceeded).
    await act(async () => {
      await result.current.retryPullFromDrive();
    });
    expect(merged.length).toBe(1);
    expect(layoutMocks.writeLabsDriveProgressJson).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.flushDriveWrite();
    });
    expect(layoutMocks.writeLabsDriveProgressJson).toHaveBeenCalledTimes(1);
  });
});

describe('flushDriveWrite writes only over the Drive version this device merged (red-team #10)', () => {
  type CloudVersion = { modifiedTime: string; etag: string; items: string[] };

  /** Drive as the tests see it: one head version, which another device can replace. */
  function fakeCloud(initial: CloudVersion) {
    let head = initial;
    let saves = 0;
    // Earlier tests in this file write too; count only this test's calls.
    layoutMocks.writeLabsDriveProgressJson.mockClear();
    layoutMocks.readLabsDriveProgressJson.mockClear();
    layoutMocks.getLabsDriveProgressFileMeta.mockImplementation(async () => ({
      etag: head.etag,
      modifiedTime: head.modifiedTime,
    }));
    layoutMocks.readLabsDriveProgressJson.mockImplementation(async () =>
      JSON.stringify({ exportedAt: '2026-01-01T00:00:00.000Z', items: head.items }),
    );
    layoutMocks.writeLabsDriveProgressJson.mockImplementation(async (_t, _f, body) => {
      saves += 1;
      head = {
        modifiedTime: `t-saved-${saves}`,
        etag: `etag-saved-${saves}`,
        items: (JSON.parse(body) as FlushEnvelope).items,
      };
      return { etag: head.etag, modifiedTime: head.modifiedTime };
    });
    return {
      /** Another device saves. */
      replace(next: CloudVersion) {
        head = next;
      },
      headItems: () => head.items,
    };
  }

  const rowPick = new Map([[labsPortfolioConflictKey('item', 'row'), 'local' as const]]);

  /** A pull that finds 'needs-choice' on Drive raises the conflict dialog instead of merging. */
  function makeConflictingFlushConfig() {
    const config = makeFlushConfig();
    config.analyzeConflict = ({ remoteEnvelope }) => ({
      localOnly: [],
      remoteOnly: [],
      autoResolved: [],
      needsReview: remoteEnvelope.items.includes('needs-choice')
        ? [{ id: 'row', label: 'Row', kind: 'item', disputed: ['here', remoteEnvelope.items.join()] }]
        : [],
    });
    return config;
  }

  afterEach(() => {
    layoutMocks.writeLabsDriveProgressJson.mockReset();
    layoutMocks.readLabsDriveProgressJson.mockReset();
    layoutMocks.getLabsDriveProgressFileMeta.mockReset();
  });

  it('pulls and merges what another device saved before writing over it', async () => {
    const cloud = fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
    const config = makeFlushConfig();
    let local: FlushPayload = { items: ['local'] };
    config.readLocalPayload = async () => local;
    const useBackup = createLabsPortfolioDriveBackup(config);
    const merged: FlushPayload[] = [];
    const { result } = renderHook(() =>
      useBackup({
        onMergePayload: async (p) => {
          merged.push(p);
          local = p;
        },
      }),
    );

    await act(async () => {
      await result.current.retryPullFromDrive();
    });
    cloud.replace({ modifiedTime: 't-5', etag: 'etag-5', items: ['cloud', 'from-phone'] });
    await act(async () => {
      await result.current.flushDriveWrite();
    });

    // The phone's save merged into local before this device wrote.
    expect(merged.map((p) => p.items)).toEqual([
      ['local', 'cloud'],
      ['local', 'cloud', 'from-phone'],
    ]);
    expect(layoutMocks.writeLabsDriveProgressJson).toHaveBeenCalledTimes(1);
    expect(cloud.headItems()).toEqual(['local', 'cloud', 'from-phone']);
  });

  it('uploads sidecars only after merging what another device saved', async () => {
    // Lyrefly adopts package files it has no recorded version for, on the strength of this
    // check. Sidecars written before it would overwrite a package the pull was about to merge.
    const cloud = fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
    const events: string[] = [];
    const config = {
      ...makeFlushConfig(),
      uploadSidecars: vi.fn(async () => void events.push('upload')),
    };
    const useBackup = createLabsPortfolioDriveBackup(config);
    const { result } = renderHook(() =>
      useBackup({ onMergePayload: async (p) => void events.push(`merge ${p.items.join(',')}`) }),
    );

    await act(async () => {
      await result.current.retryPullFromDrive();
    });
    cloud.replace({ modifiedTime: 't-5', etag: 'etag-5', items: ['cloud', 'from-phone'] });
    events.length = 0;
    await act(async () => {
      await result.current.flushDriveWrite();
    });

    expect(events).toEqual(['merge local,cloud,from-phone', 'upload']);
  });

  it('refuses to write when the pull that should merge another device stops for a conflict', async () => {
    const cloud = fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
    const useBackup = createLabsPortfolioDriveBackup(makeConflictingFlushConfig());
    const { result } = renderHook(() => useBackup({ onMergePayload: async () => {} }));

    await act(async () => {
      await result.current.retryPullFromDrive();
    });
    cloud.replace({ modifiedTime: 't-5', etag: 'etag-5', items: ['cloud', 'needs-choice'] });
    await act(async () => {
      await expect(result.current.flushDriveWrite()).rejects.toBeInstanceOf(
        LabsDriveRemoteNeedsReviewError,
      );
    });

    expect(layoutMocks.writeLabsDriveProgressJson).not.toHaveBeenCalled();
    expect(result.current.conflict).not.toBeNull();
  });

  it('refuses to retry over a conflict when Drive rejects the write as stale (412)', async () => {
    const cloud = fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
    const useBackup = createLabsPortfolioDriveBackup(makeConflictingFlushConfig());
    const { result } = renderHook(() => useBackup({ onMergePayload: async () => {} }));

    await act(async () => {
      await result.current.retryPullFromDrive();
    });
    // The phone saves between this device's version check and its write, so If-Match fails.
    layoutMocks.writeLabsDriveProgressJson.mockImplementationOnce(async () => {
      cloud.replace({ modifiedTime: 't-5', etag: 'etag-5', items: ['cloud', 'needs-choice'] });
      throw new DriveHttpError('Precondition failed', 412);
    });
    await act(async () => {
      await expect(result.current.flushDriveWrite()).rejects.toBeInstanceOf(
        LabsDriveRemoteNeedsReviewError,
      );
    });

    // Only the rejected attempt: the phone's version, and the row waiting for a choice, survive.
    expect(layoutMocks.writeLabsDriveProgressJson).toHaveBeenCalledTimes(1);
    expect(cloud.headItems()).toEqual(['cloud', 'needs-choice']);
    expect(result.current.conflict).not.toBeNull();
  });

  it('writes straight away after its own save, without pulling again', async () => {
    fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
    const useBackup = createLabsPortfolioDriveBackup(makeFlushConfig());
    const { result } = renderHook(() => useBackup({ onMergePayload: async () => {} }));

    await act(async () => {
      await result.current.retryPullFromDrive();
    });
    await act(async () => {
      await result.current.flushDriveWrite();
      await result.current.flushDriveWrite();
    });

    expect(layoutMocks.writeLabsDriveProgressJson).toHaveBeenCalledTimes(2);
    expect(layoutMocks.readLabsDriveProgressJson).toHaveBeenCalledTimes(1);
  });

  it('writes the version the conflict dialog showed once the user resolves it', async () => {
    fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['needs-choice'] });
    const useBackup = createLabsPortfolioDriveBackup(makeConflictingFlushConfig());
    const { result } = renderHook(() => useBackup({ onMergePayload: async () => {} }));

    await act(async () => {
      await result.current.retryPullFromDrive();
    });
    expect(result.current.conflict).not.toBeNull();
    await act(async () => {
      await result.current.resolveConflictWithChoices(rowPick);
    });

    expect(layoutMocks.writeLabsDriveProgressJson).toHaveBeenCalledTimes(1);
    // Once to ask, once to check that Drive still says what the person saw.
    expect(layoutMocks.readLabsDriveProgressJson).toHaveBeenCalledTimes(2);
  });

  it('asks about a row that became disputed while the dialog was open', async () => {
    fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['needs-choice'] });
    const config = makeConflictingFlushConfig();
    const rows = [{ id: 'row', label: 'Row', kind: 'item' }];
    config.analyzeConflict = () => ({ localOnly: [], remoteOnly: [], autoResolved: [], needsReview: [...rows] });
    const onMergePayload = vi.fn(async () => {});
    const useBackup = createLabsPortfolioDriveBackup(config);
    const { result } = renderHook(() => useBackup({ onMergePayload }));
    await act(async () => {
      await result.current.retryPullFromDrive();
    });

    // A second tab edits another row that Drive also changed.
    rows.push({ id: 'second', label: 'Second', kind: 'item' });
    await act(async () => {
      await result.current.resolveConflictWithChoices(rowPick);
    });

    expect(onMergePayload).not.toHaveBeenCalled();
    expect(layoutMocks.writeLabsDriveProgressJson).not.toHaveBeenCalled();
    expect(result.current.conflict?.analysis?.needsReview.map((r) => r.id)).toEqual(['row', 'second']);
  });

  it('does not write over a newer conflict that a pull found while the user was resolving the old one', async () => {
    const cloud = fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['needs-choice'] });
    const useBackup = createLabsPortfolioDriveBackup(makeConflictingFlushConfig());
    let release: () => void = () => {};
    const applying = new Promise<void>((resolve) => {
      release = resolve;
    });
    let holdMerge = false;
    const { result } = renderHook(() =>
      useBackup({
        onMergePayload: async () => {
          if (holdMerge) await applying;
        },
      }),
    );
    await act(async () => {
      await result.current.retryPullFromDrive();
    });

    // The user applies their choices for the version the dialog shows...
    holdMerge = true;
    let resolving: Promise<void> = Promise.resolve();
    await act(async () => {
      resolving = result.current.resolveConflictWithChoices(rowPick);
    });
    // ...while the phone saves again and an auto-pull finds that version still needs a choice.
    cloud.replace({ modifiedTime: 't-5', etag: 'etag-5', items: ['needs-choice', 'from-phone'] });
    await act(async () => {
      await result.current.retryPullFromDrive();
    });
    holdMerge = false;
    await act(async () => {
      release();
      await resolving;
    });

    expect(layoutMocks.writeLabsDriveProgressJson).not.toHaveBeenCalled();
    expect(cloud.headItems()).toEqual(['needs-choice', 'from-phone']);
  });

  describe('auto-push while signed in', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      localStorage.clear();
      account.identity = { email: 'e2e@test.example' };
    });
    afterEach(() => {
      vi.useRealTimers();
      account.identity = null;
    });

    const nextPushIsDue = () =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(
          LABS_DRIVE_AUTO_PUSH_MIN_INTERVAL_MS + LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS,
        );
      });

    /** An app whose local library is what the last merge or edit left. */
    function makeStatefulConfig(items: string[]) {
      const local = { items };
      const config = makeFlushConfig();
      config.readLocalPayload = async () => ({ items: local.items });
      config.buildEnvelope = (payload) => ({ exportedAt: new Date().toISOString(), items: payload.items });
      config.mergePayload = (mine, theirs) => {
        local.items = [...new Set([...theirs.items, ...mine.items])];
        return { payload: { items: local.items }, report: { merged: 0 } };
      };
      return { config, local };
    }
    const writes = layoutMocks.writeLabsDriveProgressJson;
    const reads = layoutMocks.readLabsDriveProgressJson;

    /** Mounts the app and lets the pull and push that opening it makes finish. */
    async function openApp(config: ReturnType<typeof makeFlushConfig>, onMerge: () => void = () => {}) {
      let edit = () => {};
      config.subscribeLocalChanges = (onChange) => {
        edit = () => onChange({});
        return () => {
          edit = () => {};
        };
      };
      const useBackup = createLabsPortfolioDriveBackup(config);
      const view = renderHook(() => useBackup({ onMergePayload: async () => onMerge() }));
      await nextPushIsDue();
      layoutMocks.writeLabsDriveProgressJson.mockClear();
      return { result: view.result, edit: () => act(() => edit()) };
    }

    it('sends an edit made while a push writes in the next push', async () => {
      const cloud = fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
      const { config, local } = makeStatefulConfig([]);
      const app = await openApp(config);
      const save = writes.getMockImplementation()!;
      let finishWrite = () => {};
      writes.mockImplementationOnce(async (...args) => {
        await new Promise<void>((resolve) => {
          finishWrite = resolve;
        });
        return save(...args);
      });

      local.items = ['cloud', 'first edit'];
      app.edit();
      await nextPushIsDue();
      expect(writes).toHaveBeenCalledOnce();
      local.items = ['cloud', 'first edit', 'second edit'];
      app.edit();
      await nextPushIsDue();
      expect(writes).toHaveBeenCalledOnce();

      finishWrite();
      await nextPushIsDue();
      await nextPushIsDue();
      expect(writes).toHaveBeenCalledTimes(2);
      expect(cloud.headItems()).toEqual(['cloud', 'first edit', 'second edit']);
    });

    it('sends a restored snapshot without waiting for an edit', async () => {
      const cloud = fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
      const { config } = makeStatefulConfig([]);
      const app = await openApp({
        ...config,
        undo: {
          listSnapshots: () => [],
          pushSnapshot: () => {},
          findLatestPrePull: () => undefined,
          parseSnapshotEnvelope: () => ({ exportedAt: '2026-01-01T00:00:00.000Z', items: ['removed since'] }),
          formatSnapshotTrigger: (trigger) => trigger,
          canRestore: () => true,
        },
      });
      await act(async () => {
        await app.result.current.applyUndoSnapshot!({} as never);
      });
      await nextPushIsDue();
      expect(cloud.headItems()).toContain('removed since');
    });

    it('does not push because a pull wrote to this device', async () => {
      const cloud = fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
      const merges: number[] = [];
      let announceMerge = () => {};
      const app = await openApp(makeStatefulConfig([]).config, () => {
        merges.push(1);
        announceMerge();
      });
      announceMerge = app.edit;
      cloud.replace({ modifiedTime: 't-5', etag: 'etag-5', items: ['cloud', 'from-phone'] });
      merges.length = 0;
      await act(async () => {
        await app.result.current.retryPullFromDrive();
      });
      expect(merges).toHaveLength(1);
      await nextPushIsDue();
      expect(layoutMocks.writeLabsDriveProgressJson).not.toHaveBeenCalled();
    });

    it('asks once: an edit does not go to Drive while a question is open', async () => {
      const cloud = fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
      const app = await openApp(makeConflictingFlushConfig());
      cloud.replace({ modifiedTime: 't-5', etag: 'etag-5', items: ['needs-choice'] });
      await act(async () => {
        await app.result.current.retryPullFromDrive();
      });
      const question = app.result.current.conflict;
      expect(question).not.toBeNull();

      app.edit();
      await nextPushIsDue();
      expect(app.result.current.conflict).toBe(question);

      // "Decide later" is no answer either: only the next pull may ask again.
      act(() => app.result.current.cancelConflict());
      const readsBefore = reads.mock.calls.length;
      app.edit();
      await nextPushIsDue();
      expect(app.result.current.conflict).toBeNull();
      expect(reads).toHaveBeenCalledTimes(readsBefore);
      await act(async () => {
        await app.result.current.retryPullFromDrive();
      });
      expect(app.result.current.conflict).not.toBeNull();
      expect(layoutMocks.writeLabsDriveProgressJson).not.toHaveBeenCalled();

      await act(async () => {
        await app.result.current.resolveConflictWithChoices(rowPick);
      });
      expect(layoutMocks.writeLabsDriveProgressJson).toHaveBeenCalledOnce();
    });

    it('leaves Drive alone when opening the app pulls and has nothing to send', async () => {
      const cloud = fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
      const { config, local } = makeStatefulConfig([]);
      let edit = () => {};
      config.subscribeLocalChanges = (onChange) => {
        edit = () => onChange({});
        return () => {};
      };
      const useBackup = createLabsPortfolioDriveBackup(config);
      renderHook(() => useBackup({ onMergePayload: async () => {} }));
      await nextPushIsDue();
      expect(local.items).toEqual(['cloud']);
      expect(writes).not.toHaveBeenCalled();
      expect(reads).toHaveBeenCalledTimes(1);

      // The next edit writes over the version that pull read, without another pull.
      local.items = ['cloud', 'edited here'];
      act(() => edit());
      await nextPushIsDue();
      expect(writes).toHaveBeenCalledOnce();
      expect(writes.mock.calls[0]?.[3]).toBe('etag-1');
      expect(reads).toHaveBeenCalledTimes(1);
      expect(cloud.headItems()).toEqual(['cloud', 'edited here']);
    });

    it('still merges what another device saved after a skipped write', async () => {
      const cloud = fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
      const { config, local } = makeStatefulConfig([]);
      const app = await openApp(config);
      cloud.replace({ modifiedTime: 't-5', etag: 'etag-5', items: ['cloud', 'from-phone'] });
      local.items = ['cloud', 'edited here'];
      app.edit();
      await nextPushIsDue();
      expect(cloud.headItems()).toEqual(['cloud', 'from-phone', 'edited here']);
    });

    it('sends work this device holds that Drive lacks when the app opens', async () => {
      const cloud = fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
      await openApp(makeStatefulConfig(['made while signed out']).config);
      expect(cloud.headItems()).toEqual(['cloud', 'made while signed out']);
    });

    it('sends what a sidecar upload adds to the library', async () => {
      const cloud = fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
      const { config, local } = makeStatefulConfig([]);
      config.uploadSidecars = async () => {
        local.items = ['cloud', 'uploaded file id'];
      };
      await openApp(config);
      expect(cloud.headItems()).toEqual(['cloud', 'uploaded file id']);
    });

    it('does not write twice for an edit that the push after a pull already sent', async () => {
      fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
      const { config } = makeStatefulConfig(['left by the last session']);
      localStorage.setItem(`labs_drive_needs_push_${config.appFolderName}`, '1');
      const useBackup = createLabsPortfolioDriveBackup(config);
      renderHook(() => useBackup({ onMergePayload: async () => {} }));
      await nextPushIsDue();
      expect(writes).toHaveBeenCalledOnce();
      expect(localStorage.getItem(`labs_drive_needs_push_${config.appFolderName}`)).toBeNull();
    });

    it('merges again when an edit lands before the merge is written back', async () => {
      const cloud = fakeCloud({ modifiedTime: 't-1', etag: 'etag-1', items: ['cloud'] });
      const stored = { items: ['here'] };
      const config = makeFlushConfig();
      config.readLocalPayload = async () => ({ items: [...stored.items] });
      let editOnce = () => {
        editOnce = () => {};
        stored.items = ['here', 'saved during the merge'];
      };
      const useBackup = createLabsPortfolioDriveBackup(config);
      renderHook(() =>
        useBackup({
          onMergePayload: async (merged, basedOn) => {
            editOnce();
            assertLabsDriveLocalUnchanged(stored, basedOn);
            stored.items = merged.items;
          },
        }),
      );
      await nextPushIsDue();
      expect(stored.items).toEqual(['here', 'saved during the merge', 'cloud']);
      expect(cloud.headItems()).toEqual(stored.items);
    });
  });
});
