import type { Page } from '@playwright/test';

/**
 * Times the sound an app makes against its media element, for playback that follows the element's
 * clock. Play a recording with a burst on every beat (`createBeatWavBlob`, `stanzaE2eBootstrap.ts`).
 */

declare global {
  interface Window {
    /** Per context: [context time, energy] of each render block that reached the speaker. */
    __energy?: Array<Array<[number, number]>>;
    /** Per context: [context time, media time] once a frame while the element plays. */
    __readings?: Array<Array<[number, number]>>;
  }
}

/** Centre of energy of `createBeatWavBlob`'s burst after its beat, in seconds of song. */
const SOURCE_CENTRE_SEC = 0.005;

/**
 * Tap whatever reaches the speaker, beside the clock of a media element: the one matching
 * `selector`, or else the last one played. Call before `page.goto`.
 */
export async function installSpeakerTap(
  page: Page,
  selector: string | null = null
): Promise<void> {
  await page.addInitScript((mediaSelector) => {
    const played: { media: HTMLMediaElement | null } = { media: null };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      played.media = this;
      return play.call(this);
    };
    window.__energy = [];
    window.__readings = [];
    const contexts: AudioContext[] = [];
    // Energy per render block, posted as [context time, energy] for the blocks that have any.
    const source = `registerProcessor('energy-tap', class extends AudioWorkletProcessor {
      process([input]) {
        let energy = 0;
        for (const x of input[0] ?? []) energy += x * x;
        if (energy > 1e-5) this.port.postMessage([currentTime, energy]);
        return true;
      }
    });`;
    const url = URL.createObjectURL(
      new Blob([source], { type: 'text/javascript' })
    );
    const taps = new WeakMap<BaseAudioContext, Promise<AudioNode>>();
    const connect = AudioNode.prototype.connect as (
      this: AudioNode,
      ...args: unknown[]
    ) => AudioNode;
    const tapFor = (context: AudioContext) => {
      let tap = taps.get(context);
      if (!tap) {
        const id = contexts.push(context) - 1;
        window.__readings![id] = [];
        window.__energy![id] = [];
        tap = context.audioWorklet.addModule(url).then(() => {
          const node = new AudioWorkletNode(context, 'energy-tap');
          node.port.onmessage = (e: MessageEvent<[number, number]>) =>
            window.__energy![id]!.push(e.data);
          connect.call(node, context.destination);
          return node;
        });
        taps.set(context, tap);
      }
      return tap;
    };
    AudioNode.prototype.connect = function (
      this: AudioNode,
      ...args: unknown[]
    ) {
      if (
        args[0] instanceof AudioDestinationNode &&
        this.context instanceof AudioContext
      ) {
        void tapFor(this.context).then((tap) => connect.call(this, tap));
      }
      return connect.apply(this, args);
    } as typeof AudioNode.prototype.connect;
    const read = () => {
      const media = mediaSelector
        ? document.querySelector<HTMLMediaElement>(mediaSelector)
        : played.media;
      if (media && !media.paused && !media.seeking) {
        contexts.forEach((c, i) =>
          window.__readings![i]!.push([c.currentTime, media.currentTime])
        );
      }
      requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  }, selector);
}

/**
 * Centre of energy of each burst, in context time. A whole burst, not its first loud sample:
 * stretching spreads a burst both ways, which would read as early.
 */
function burstCentres(blocks: Array<[number, number]>): number[] {
  const floor = Math.max(...blocks.map(([, e]) => e)) * 0.005;
  const bursts: Array<Array<[number, number]>> = [];
  for (const block of blocks.filter(([, e]) => e > floor)) {
    const current = bursts.at(-1);
    if (current && block[0] - current.at(-1)![0] < 0.1) current.push(block);
    else bursts.push([block]);
  }
  return bursts.map(
    (burst) =>
      burst.reduce((a, [t, e]) => a + t * e, 0) /
      burst.reduce((a, [, e]) => a + e, 0)
  );
}

/** The readings of the pass playing at `at`: a loop wrap makes the media clock go backwards. */
function samePass(
  readings: Array<[number, number]>,
  at: number
): Array<[number, number]> {
  let from = 0;
  let to = readings.length;
  for (let i = 1; i < readings.length; i++) {
    if (readings[i]![1] >= readings[i - 1]![1]) continue;
    if (readings[i]![0] <= at) from = i;
    else {
      to = i;
      break;
    }
  }
  return readings.slice(from, to);
}

/**
 * For each burst heard: when, and how many ms it was ahead of the element (late is negative).
 * The element's place comes from a line through a second of readings, as single ones jitter.
 */
export async function heardAgainstElement(
  page: Page,
  rate: number,
  beatSec: number
) {
  const { energy, readings } = await page.evaluate(() => ({
    energy: window.__energy!,
    readings: window.__readings!,
  }));
  const bursts = energy.flatMap((blocks, context) =>
    burstCentres(blocks).map((at) => ({ context, at }))
  );
  return bursts.flatMap(({ context, at }) => {
    const near = samePass(readings[context]!, at).filter(
      ([t]) => Math.abs(t - at) < 0.5
    );
    if (near.length < 10) return [];
    const mt = near.reduce((a, [t]) => a + t, 0) / near.length;
    const mm = near.reduce((a, [, m]) => a + m, 0) / near.length;
    const slope =
      near.reduce((a, [t, m]) => a + (t - mt) * (m - mm), 0) /
      near.reduce((a, [t]) => a + (t - mt) ** 2, 0);
    const element = mm + slope * (at - mt);
    const beat = Math.round((element - SOURCE_CENTRE_SEC) / beatSec);
    const heard = beat * beatSec + SOURCE_CENTRE_SEC;
    return [{ at, beat, aheadMs: ((heard - element) / rate) * 1000 }];
  });
}
