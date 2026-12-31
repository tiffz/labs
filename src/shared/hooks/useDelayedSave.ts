import { useEffect, useState } from 'react';

type Save = () => Promise<unknown>;
type Entry = { save: Save; timer: number | null; failed: boolean };

const RETRY_MS = 4000;

class DelayedSaves {
  private readonly entries = new Map<string, Entry>();
  private mounted = false;

  constructor(
    private readonly delayMs: number,
    private readonly onFailedChange: (failed: boolean) => void,
  ) {}

  readonly isMounted = (): boolean => this.mounted;

  /** True until the wait ends and the save starts. */
  readonly isWaiting = (key: string): boolean => this.entries.get(key)?.timer != null;

  /** Save after a pause. A newer save for the same row replaces the one waiting. */
  readonly schedule = (key: string, save: Save): void => {
    const old = this.entries.get(key);
    this.clearTimer(old);
    const entry: Entry = { save, timer: null, failed: old?.failed ?? false };
    this.entries.set(key, entry);
    this.start(key, entry, this.delayMs);
  };

  /** Drop the save: the edit was undone, or the row is being deleted. */
  readonly cancel = (key: string): void => {
    this.clearTimer(this.entries.get(key));
    this.entries.delete(key);
    this.report();
  };

  /** Start every waiting save now, because the page is about to show something else. */
  readonly flush = (): void => {
    for (const [key, entry] of [...this.entries]) {
      if (entry.timer != null) void this.run(key, entry);
    }
  };

  readonly mount = (): (() => void) => {
    this.mounted = true;
    const onHidden = () => {
      if (document.visibilityState === 'hidden') this.flush();
    };
    window.addEventListener('pagehide', this.flush);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('pagehide', this.flush);
      document.removeEventListener('visibilitychange', onHidden);
      this.mounted = false;
      this.flush();
    };
  };

  private start(key: string, entry: Entry, delay: number): void {
    entry.timer = window.setTimeout(() => void this.run(key, entry), delay);
  }

  private clearTimer(entry: Entry | undefined): void {
    if (entry?.timer != null) window.clearTimeout(entry.timer);
  }

  private async run(key: string, entry: Entry): Promise<void> {
    this.clearTimer(entry);
    entry.timer = null;
    try {
      await entry.save();
      if (this.entries.get(key) === entry) this.entries.delete(key);
    } catch (error) {
      console.warn('[labs] a save failed', error);
      // A newer edit or a delete took over, or nobody is left to hear about it.
      if (!this.mounted || this.entries.get(key) !== entry) return;
      entry.failed = true;
      this.start(key, entry, RETRY_MS);
    }
    this.report();
  }

  private report(): void {
    this.onFailedChange([...this.entries.values()].some((entry) => entry.failed));
  }
}

/**
 * Saves that wait for a pause in typing, and are not dropped when the page changes.
 *
 * - Leaving the page or hiding the tab starts the waiting saves at once. So does closing or reloading
 *   it, but there Chromium often stops the write before it lands (measured). Stanza's
 *   `stanzaPendingEdits` shows how to survive that.
 * - A save that rejects runs again until it works. `failed` is true meanwhile, so the page can say so.
 * - `cancel` before you delete the row, or the waiting save brings it back.
 * - A save may end after the page is gone. Check `isMounted()` before you navigate or add an undo step.
 *
 * `key` names the row, so a waiting save for one row survives an edit to another.
 */
export function useDelayedSave(delayMs: number) {
  const [failed, setFailed] = useState(false);
  const [saves] = useState(() => new DelayedSaves(delayMs, setFailed));
  useEffect(() => saves.mount(), [saves]);
  return { saves, failed };
}
