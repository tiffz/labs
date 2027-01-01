import { expect, type Page } from '@playwright/test';
import { installAudioBufferTap } from './audioBufferTap';

/** One sound the page scheduled, timed by when it is heard rather than when its source starts. */
export interface HeardSound {
  /** File the buffer came from, e.g. `click.mp3`; `synth` for an oscillator. */
  name: string;
  /** Audio-clock time the sound is first heard: its start plus any silence in the file not skipped. */
  heard: number;
  /** Which audio clock it plays on. Times on two clocks do not compare. */
  clock: number;
}

declare global {
  interface Window {
    __heardSounds?: HeardSound[];
  }
}

/** Record every sound the page schedules, from before app code runs. Read it with `heardSounds`. */
export async function installHeardSoundsProbe(page: Page): Promise<void> {
  await installAudioBufferTap(page);
  await page.addInitScript(() => {
    window.__heardSounds = [];
    const tap = window.__labsAudioTap!;
    tap.onStart((event) => {
      if (!event.buffer) return;
      window.__heardSounds!.push({
        name: event.sample,
        heard: event.heard,
        clock: event.clock,
      });
    });
    const oscillatorStart = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (this: OscillatorNode, when = 0) {
      window.__heardSounds!.push({
        name: 'synth',
        heard: Math.max(when, this.context.currentTime),
        clock: tap.clockOf(this.context),
      });
      return oscillatorStart.call(this, when);
    };
  });
}

/** Clicks and notes recorded so far. */
export async function heardSounds(page: Page): Promise<{ clicks: HeardSound[]; notes: HeardSound[] }> {
  const all = await page.evaluate(() => window.__heardSounds!);
  return {
    clicks: all.filter((s) => s.name === 'click.mp3'),
    notes: all.filter((s) => s.name !== 'click.mp3'),
  };
}

/**
 * Run the page about six times slower than a fast laptop, as a slow phone would. CI runners and
 * remote Linux VMs are already about half that laptop's speed, and the throttle multiplies whatever
 * machine it runs on.
 */
export async function slowDevice(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', {
    rate: process.env.CI || process.platform === 'linux' ? 3 : 6,
  });
}

/** Every bar that starts under these clicks has a chord on its first click, on the same clock. */
export function expectChordOnEachBar(clicks: HeardSound[], notes: HeardSound[], beatsPerBar: number): void {
  clicks.forEach((click, i) => {
    if (i % beatsPerBar !== 0) return;
    const nearest = Math.min(
      ...notes.filter((note) => note.clock === click.clock).map((note) => Math.abs(note.heard - click.heard)),
    );
    expect(nearest, `chord at click ${i + 1}`).toBeLessThan(0.005);
  });
}
