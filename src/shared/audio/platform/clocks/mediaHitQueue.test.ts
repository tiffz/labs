import { describe, expect, it } from 'vitest';
import { MediaHitQueue } from './mediaHitQueue';

/** Random playback is covered by `../hooks/playbackTiming.fuzz.test.ts`; this is what it rarely hits. */
describe('MediaHitQueue', () => {
  const grid = { anchorSec: 0, beatSec: 0.5 };
  const look = (queue: MediaHitQueue, audioTime: number, mediaTime: number) =>
    queue.next({ audioTime, mediaTime, rate: 1 }, grid, { lookAheadSec: 0.5 });

  it('never queues a sounded beat again, though the clock falls back twice', () => {
    const queue = new MediaHitQueue();
    // The clock creeps ahead at a start. Timed from there, the beat at 1.0 sounds at 10.005.
    look(queue, 9.97, 0.965);
    // Then the music catches up: each new reading says that beat is still to come.
    expect(look(queue, 10.01, 0.985).due!.from).toBeGreaterThan(1);
    expect(look(queue, 10.02, 0.975).due!.from).toBeGreaterThan(1);
  });

  it('owes the beat a short seek ahead lands on, though it is too short a leap to be a jump', () => {
    const queue = new MediaHitQueue();
    look(queue, 10, 0.8);
    const load = (audioTime: number, mediaTime: number, loading: boolean) =>
      queue.next({ audioTime, mediaTime, rate: 1 }, grid, {
        lookAheadSec: 0.5,
        loading,
      });
    expect(load(10.02, 1, true)).toMatchObject({ stale: true, due: null });
    const { owed } = load(10.4, 1.15, false);
    expect(owed!.from).toBeLessThan(1);
    expect(owed!.to).toBeGreaterThan(1);
  });
});
