/**
 * What a person's pick in the Drive review dialog must do, run against a real app.
 *
 * Renders the app's own account menu (so the real dialog, context, hook, merge and local store) and
 * plays two devices in turn against one fake Drive. Every portfolio app that shows
 * `LabsPortfolioConflictReviewDialog` runs this suite; `labsPortfolioConflictPickGuardrails.test.ts`
 * fails when one does not.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LabsBlockingJobProvider, labsBlockingJobsActive } from '../../jobs/LabsBlockingJobContext';
import { conflictPickDrive } from './conflictPickFakes';

export type ConflictPickSide = 'local' | 'remote';

export type ConflictPickDevice<TData> = { data: TData; storage: Record<string, string> };

export type ConflictPickApp<TData> = {
  /** The app's provider and account menu. */
  ui: () => ReactElement;
  /** Replace this browser's local store with `data`, and forget any module state. */
  load: (data: TData) => Promise<void>;
  save: () => Promise<TData>;
  /** What each device holds before its first sync. */
  base: (device: 'A' | 'B') => TData;
  /**
   * One device's edit to the shared row, made now. Edits by different devices must need a choice.
   * `newest` says whether this will be the newer of the two copies in dispute.
   */
  edit: (data: TData, by: 'A' | 'B' | 'late', newest: boolean) => TData;
  /** The disputed value of the shared row, as {@link edit} wrote it. */
  value: (data: TData) => string;
  expected: Record<'A' | 'B' | 'late', string>;
  /** Set when the shared row is one the app cannot edit and always takes from Drive at the next pull. */
  driveWinsNextPull?: boolean;
};

const DIALOG_TITLE = 'Review sync changes';
const PICK_LABEL = { local: 'Keep this device', remote: 'Use Drive' } as const;
const MINUTE = 60_000;
const START = Date.UTC(2026, 11, 1, 10, 0, 0);

export function advanceMinutes(minutes: number): void {
  vi.setSystemTime(Date.now() + minutes * MINUTE);
}

export function conflictPickKit<TData>(app: ConflictPickApp<TData>) {
  function newDevice(name: 'A' | 'B'): ConflictPickDevice<TData> {
    return { data: app.base(name), storage: {} };
  }

  const session = {
    pull: () =>
      act(async () => {
        await conflictPickDrive.autoSync!.pullFromDriveAndMerge({ silent: true });
      }),
    push: () =>
      act(async () => {
        await conflictPickDrive.autoSync!.flushDriveWrite({ silent: true });
      }),
    /** An edit while the app is open: here, in a second tab, or by an autosave. */
    edit: (by: 'A' | 'B' | 'late', newest: boolean) =>
      act(async () => app.load(app.edit(await app.save(), by, newest))),
    asks: () => screen.queryByText(DIALOG_TITLE) !== null,
    choose: (side: ConflictPickSide) => fireEvent.click(screen.getByText(PICK_LABEL[side])),
    apply: () => fireEvent.click(screen.getByText('Apply choices and sync')),
    settled: () => waitFor(() => expect(labsBlockingJobsActive()).toBe(false), { timeout: 10_000 }),
    pick: async (side: ConflictPickSide) => {
      session.choose(side);
      session.apply();
      await session.settled();
    },
  };

  /** Open the app on `device`, run `body`, then keep what the device now holds. */
  async function on(
    device: ConflictPickDevice<TData>,
    body: (s: typeof session) => Promise<void>,
  ): Promise<void> {
    localStorage.clear();
    for (const [key, value] of Object.entries(device.storage)) localStorage.setItem(key, value);
    await app.load(device.data);
    await act(async () => {
      render(<LabsBlockingJobProvider>{app.ui()}</LabsBlockingJobProvider>);
    });
    await body(session);
    device.data = await app.save();
    device.storage = { ...localStorage };
    cleanup();
  }

  /** Two synced devices, then an edit on each. B's reaches Drive first, so A has to choose. */
  async function conflicted(newer: 'A' | 'B') {
    const a = newDevice('A');
    const b = newDevice('B');
    await on(a, async (s) => {
      await s.pull();
      await s.push();
    });
    await on(b, async (s) => {
      await s.pull();
      await s.push();
    });
    await on(a, (s) => s.pull());
    advanceMinutes(10);
    if (newer === 'B') a.data = app.edit(a.data, 'A', false);
    advanceMinutes(10);
    await on(b, async (s) => {
      await s.pull();
      await s.edit('B', newer === 'B');
      advanceMinutes(1);
      await s.push();
    });
    // B opens the app once more and edits nothing.
    advanceMinutes(2);
    await on(b, (s) => s.pull());
    advanceMinutes(10);
    if (newer === 'A') a.data = app.edit(a.data, 'A', true);
    advanceMinutes(10);
    return { a, b };
  }

  function useSuiteClock(): void {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: START });
      vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client-id');
      conflictPickDrive.reset();
    });
    afterEach(() => {
      cleanup();
      vi.useRealTimers();
      vi.unstubAllEnvs();
      localStorage.clear();
    });
  }

  return { on, conflicted, useSuiteClock };
}

export function describeConflictPicks<TData>(name: string, app: ConflictPickApp<TData>): void {
  const { on, conflicted, useSuiteClock } = conflictPickKit(app);
  const wanted = (side: ConflictPickSide) => app.expected[side === 'local' ? 'A' : 'B'];

  describe(`${name}: a pick in the review dialog`, () => {
    useSuiteClock();

    for (const newer of ['A', 'B'] as const) {
      for (const side of ['local', 'remote'] as const) {
        it(`${PICK_LABEL[side]} stands on both devices when ${newer === 'A' ? 'this device' : 'Drive'} is newer`, async () => {
          const { a, b } = await conflicted(newer);
          await on(a, async (s) => {
            await s.pull();
            expect(s.asks()).toBe(true);
            await s.pick(side);
            expect(s.asks()).toBe(false);
          });
          expect(app.value(a.data)).toBe(wanted(side));
          expect(conflictPickDrive.json).toContain(wanted(side));

          for (const device of [b, a, b]) {
            advanceMinutes(5);
            await on(device, async (s) => {
              await s.pull();
              expect(s.asks()).toBe(false);
              await s.push();
            });
            expect(app.value(device.data)).toBe(wanted(side));
          }
        });
      }
    }

    it('asks again when this device changed after the dialog opened', async () => {
      const { a } = await conflicted('A');
      await on(a, async (s) => {
        await s.pull();
        s.choose('remote');
        advanceMinutes(1);
        await s.edit('late', true);
        s.apply();
        await s.settled();
        expect(s.asks()).toBe(true);
      });
      expect(app.value(a.data)).toBe(app.expected.late);
    });

    it('asks again when Drive changed after the dialog opened', async () => {
      const { a, b } = await conflicted('B');
      advanceMinutes(1);
      const seen = { json: conflictPickDrive.json, modifiedMs: conflictPickDrive.modifiedMs };
      await on(b, async (s) => {
        await s.pull();
        await s.edit('late', true);
        advanceMinutes(1);
        await s.push();
      });
      const moved = conflictPickDrive.json;
      Object.assign(conflictPickDrive, seen);
      await on(a, async (s) => {
        await s.pull();
        s.choose('local');
        conflictPickDrive.save(moved);
        s.apply();
        await s.settled();
        expect(s.asks()).toBe(true);
      });
      expect(conflictPickDrive.json).toBe(moved);
    });

    it('makes the other device ask when it was edited offline before the pick', async () => {
      const { a, b } = await conflicted('A');
      b.data = app.edit(b.data, 'late', false);
      advanceMinutes(15);
      await on(a, async (s) => {
        await s.pull();
        await s.pick('local');
      });
      advanceMinutes(5);
      await on(b, async (s) => {
        await s.pull();
        expect(s.asks()).toBe(true);
      });
      expect(app.value(b.data)).toBe(app.expected.late);
    });

    it('keeps the dialog locked while it saves, even when a background pull ends', async () => {
      const { a } = await conflicted('A');
      await on(a, async (s) => {
        await s.pull();
        s.choose('local');
        let release: () => void = () => {};
        conflictPickDrive.holdToken = new Promise<void>((resolve) => {
          release = resolve;
        });
        s.apply();
        const background = conflictPickDrive.autoSync!.pullFromDriveAndMerge({ silent: true });
        const apply = () => screen.getByText<HTMLButtonElement>('Apply choices and sync');
        await waitFor(() => expect(apply().disabled).toBe(true));
        conflictPickDrive.holdToken = null;
        await act(async () => {
          await conflictPickDrive.autoSync!.pullFromDriveAndMerge({ silent: true });
        });
        expect(apply().disabled).toBe(true);
        await act(async () => {
          release();
          await background;
        });
        await s.settled();
      });
    });

    it('keeps the pick when the upload fails, and sends it later without a second question', async () => {
      const { a, b } = await conflicted('A');
      const before = conflictPickDrive.json;
      await on(a, async (s) => {
        await s.pull();
        conflictPickDrive.duringUpload = async () => {
          throw new Error('offline');
        };
        await s.pick('local');
        expect(app.value(await app.save())).toBe(app.expected.A);
        expect(conflictPickDrive.json).toBe(before);

        advanceMinutes(1);
        await s.pull();
        expect(s.asks()).toBe(false);
        await s.push();
      });
      expect(app.value(a.data)).toBe(app.expected.A);
      await on(b, (s) => s.pull());
      expect(app.value(b.data)).toBe(app.expected.A);
    });

    for (const side of ['local', 'remote'] as const) {
      it(`takes ${PICK_LABEL[side]} although Drive got a save about something else meanwhile`, async () => {
        const { a, b } = await conflicted('A');
        await on(a, async (s) => {
          await s.pull();
          s.choose(side);
          advanceMinutes(1);
          const exportedAt = new Date().toISOString();
          conflictPickDrive.save(JSON.stringify({ ...JSON.parse(conflictPickDrive.json), exportedAt }));
          s.apply();
          await s.settled();
          expect(s.asks()).toBe(false);
        });
        expect(app.value(a.data)).toBe(wanted(side));
        advanceMinutes(5);
        await on(b, async (s) => {
          await s.pull();
          expect(s.asks()).toBe(false);
        });
        expect(app.value(b.data)).toBe(wanted(side));
      });

      it(`carries ${PICK_LABEL[side]} to a device that kept no record of its last sync`, async () => {
        const { a, b } = await conflicted('A');
        for (const device of [a, b]) {
          for (const key of Object.keys(device.storage)) if (key.startsWith('labs_drive_row_base')) delete device.storage[key];
        }
        await on(a, async (s) => {
          await s.pull();
          await s.pick(side);
        });
        for (const device of [b, a, b, a]) {
          advanceMinutes(5);
          await on(device, async (s) => {
            await s.pull();
            expect(s.asks()).toBe(false);
            await s.push();
          });
        }
        expect(app.value(a.data)).toBe(wanted(side));
        expect(app.value(b.data)).toBe(wanted(side));
      });
    }

    it('keeps an edit saved here while the pick uploads', async () => {
      const { a } = await conflicted('A');
      await on(a, async (s) => {
        await s.pull();
        conflictPickDrive.duringUpload = async () => {
          advanceMinutes(1);
          await app.load(app.edit(await app.save(), 'late', true));
        };
        await s.pick('local');
        await waitFor(async () => expect(app.value(await app.save())).toBe(app.expected.late));
        if (app.driveWinsNextPull) return;
        advanceMinutes(1);
        await s.pull();
        expect(s.asks()).toBe(false);
        await s.push();
      });
      expect(app.value(a.data)).toBe(app.expected.late);
    });
  });
}
