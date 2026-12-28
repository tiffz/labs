import { describe, expect, it } from 'vitest';
import { Transport } from './transport';

function makeContext() {
  let now = 0;
  return {
    get currentTime() {
      return now;
    },
    setTime(value: number) {
      now = value;
    },
  } as AudioContext & { setTime: (value: number) => void };
}

describe('Transport', () => {
  it('keeps loop position stable across long runtimes', () => {
    const ctx = makeContext();
    const transport = new Transport(ctx);
    transport.start(120, 16, { numerator: 4, denominator: 4 });

    // 10 minutes at 120 BPM = 1200 beats -> position should wrap cleanly.
    ctx.setTime(600);
    const position = transport.getPositionInBeats();
    expect(position).toBeCloseTo(0, 6);
    expect(transport.getLoopCount()).toBe(75);
  });

  it('preserves beat position when tempo changes at runtime', () => {
    const ctx = makeContext();
    const transport = new Transport(ctx);
    transport.start(120, 16, { numerator: 4, denominator: 4 });

    ctx.setTime(2.75); // 5.5 beats at 120 BPM.
    const before = transport.getPositionInBeats();
    transport.setTempo(90);
    const after = transport.getPositionInBeats();

    expect(after).toBeCloseTo(before, 4);
  });

  it('puts beat 0 after the lead-in and holds position at 0 until then', () => {
    const ctx = makeContext();
    ctx.setTime(10);
    const transport = new Transport(ctx);
    transport.start(120, 16, { numerator: 4, denominator: 4 }, 0.05);

    expect(transport.beatToAudioTime(0)).toBeCloseTo(10.05, 6);
    expect(transport.getPositionInBeats()).toBe(0);
    expect(transport.getLoopCount()).toBe(0);

    ctx.setTime(10.3); // 0.25 s past beat 0 = half a beat at 120 BPM.
    expect(transport.getPositionInBeats()).toBeCloseTo(0.5, 6);
  });

  it('counts signed beats up to beat 0 and on through a loop, for clicks queued ahead', () => {
    const ctx = makeContext();
    ctx.setTime(10);
    const transport = new Transport(ctx);
    transport.start(120, 4, { numerator: 4, denominator: 4 }, 0.05);
    expect(transport.getSignedBeatsElapsed()).toBeCloseTo(-0.1, 6);

    ctx.setTime(12.3); // 2.25 s past beat 0: half a beat into the second loop.
    expect(transport.getPositionInBeats()).toBeCloseTo(0.5, 6);
    expect(transport.getSignedBeatsElapsed()).toBeCloseTo(4.5, 6);
  });
});
