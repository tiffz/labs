// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { DerivedSegment } from './segments';
import { STANZA_LOOP_WRAP_TOLERANCE_SEC } from './stanzaPlaybackLoop';
import { createStanzaLoopWrapGuard } from './stanzaLoopWrapGuard';
import {
  evaluateStanzaTransportLoopTick,
  resolveStanzaAccompanimentLoopEnd,
  resolveStanzaLoopPlaybackWindow,
} from './stanzaTransportLoop';

function seg(index: number, start: number, end: number): DerivedSegment {
  return { id: `seg-${index}`, index, start, end, label: `s${index}` };
}

const segments: DerivedSegment[] = [
  seg(0, 0, 10),
  seg(1, 10, 20),
  seg(2, 20, 30),
  seg(3, 30, 40),
  seg(4, 40, 50),
];

describe('resolveStanzaLoopPlaybackWindow', () => {
  it('uses full transport duration for loopAll when no sections are skipped', () => {
    const window = resolveStanzaLoopPlaybackWindow({
      loopMode: 'loopAll',
      duration: 180,
      selectionSpan: null,
      segments: [seg(0, 0, 90)],
      skipped: {},
    });
    expect(window?.loopWrapEnd).toBeCloseTo(180 - 0.02);
    expect(window?.windowEnd).toBe(180);
  });

  it('uses playable anchors for loopSelection when the tail is skipped', () => {
    const window = resolveStanzaLoopPlaybackWindow({
      loopMode: 'loopSelection',
      duration: 50,
      selectionSpan: { start: 20, end: 50 },
      segments,
      skipped: { 'seg-3': true, 'seg-4': true },
    });
    expect(window?.loopWrapEnd).toBeCloseTo(30 - 0.02);
    expect(window?.windowEnd).toBe(50);
  });
});

describe('resolveStanzaAccompanimentLoopEnd', () => {
  const base = { duration: 50, segments, skipped: {}, transportTime: 12 };

  it('stops the metronome and drums where a section loop wraps, so its end beat is not played', () => {
    const loop = resolveStanzaAccompanimentLoopEnd({
      ...base,
      loopMode: 'loopSelection',
      selectionSpan: { start: 10, end: 20 },
    });
    // The wrap fires here (`shouldWrapLoopSelection` on the playable end, just inside the section);
    // a beat at 20 is the next pass's beat 1.
    expect(loop?.end).toBeCloseTo(
      20 - 0.02 - STANZA_LOOP_WRAP_TOLERANCE_SEC,
      9
    );
    expect(loop?.start).toBe(10);
  });

  it('stops before a skipped tail, where the wrap really happens', () => {
    const loop = resolveStanzaAccompanimentLoopEnd({
      ...base,
      loopMode: 'loopSelection',
      selectionSpan: { start: 20, end: 50 },
      skipped: { 'seg-3': true, 'seg-4': true },
    });
    expect(loop?.end).toBeCloseTo(
      30 - 0.02 - STANZA_LOOP_WRAP_TOLERANCE_SEC,
      9
    );
    expect(loop?.start).toBe(20);
  });

  it('stops at the end of the track when the whole song loops', () => {
    const loop = resolveStanzaAccompanimentLoopEnd({
      ...base,
      loopMode: 'loopAll',
      selectionSpan: null,
    });
    expect(loop?.end).toBeCloseTo(
      50 - 0.02 - STANZA_LOOP_WRAP_TOLERANCE_SEC,
      9
    );
    expect(loop?.start).toBe(0);
  });

  it('bounds nothing while the whole-song loop plays past a short reported duration', () => {
    // `loopAll` grows the duration to the playhead each tick until the media stops; a bound one
    // tick behind the playhead would queue no hits at all.
    expect(
      resolveStanzaAccompanimentLoopEnd({
        ...base,
        loopMode: 'loopAll',
        selectionSpan: null,
        transportTime: 50.016,
      })
    ).toBeNull();
    // At the media end itself the bound holds, so the end beat stays the next pass's beat 1.
    expect(
      resolveStanzaAccompanimentLoopEnd({
        ...base,
        loopMode: 'loopAll',
        selectionSpan: null,
        transportTime: 50,
      })
    ).not.toBeNull();
  });

  it('is null when playback does not loop', () => {
    expect(
      resolveStanzaAccompanimentLoopEnd({
        ...base,
        loopMode: 'through',
        selectionSpan: null,
      })
    ).toBeNull();
  });
});

describe('evaluateStanzaTransportLoopTick', () => {
  it('pauses instead of infinite seek when every section in a loop window is skipped', () => {
    const result = evaluateStanzaTransportLoopTick({
      transportTime: 22,
      duration: 50,
      loopMode: 'loopSelection',
      segments,
      skipped: { 'seg-2': true, 'seg-3': true },
      selectionSpan: { start: 20, end: 40 },
      previousTransportTime: 21.9,
      stalledFrames: 0,
      userEnteredSectionId: null,
    });
    expect(result.skipSeekTarget).toBeNull();
    expect(result.skipExhaustedPause).toBe(true);
    expect(result.wrapSeekTarget).toBeNull();
  });

  it('does not wrap loopAll while transport is still advancing past a short duration', () => {
    const reported = 175;
    const near = reported - STANZA_LOOP_WRAP_TOLERANCE_SEC * 0.5;
    const first = evaluateStanzaTransportLoopTick({
      transportTime: near,
      duration: reported,
      loopMode: 'loopAll',
      segments: [seg(0, 0, reported)],
      skipped: undefined,
      selectionSpan: null,
      previousTransportTime: near - 0.05,
      stalledFrames: 0,
      userEnteredSectionId: null,
    });
    expect(first.wrapSeekTarget).toBeNull();

    const second = evaluateStanzaTransportLoopTick({
      transportTime: near + 0.02,
      duration: reported,
      loopMode: 'loopAll',
      segments: [seg(0, 0, reported)],
      skipped: undefined,
      selectionSpan: null,
      previousTransportTime: first.nextPreviousTransportTime,
      stalledFrames: first.nextStalledFrames,
      userEnteredSectionId: null,
    });
    expect(second.wrapSeekTarget).toBeNull();
    expect(second.grownDuration).toBeGreaterThan(reported);
  });

  it('does not wrap loopAll at a short section span when skip map is empty', () => {
    const reported = 180;
    const frozen = 89.5;
    let prev: number | null = frozen - 0.01;
    let stalled = 0;
    let result = evaluateStanzaTransportLoopTick({
      transportTime: frozen,
      duration: reported,
      loopMode: 'loopAll',
      segments: [seg(0, 0, 90)],
      skipped: {},
      selectionSpan: null,
      previousTransportTime: prev,
      stalledFrames: stalled,
      userEnteredSectionId: null,
    });
    for (let i = 0; i < 6; i++) {
      prev = result.nextPreviousTransportTime;
      stalled = result.nextStalledFrames;
      result = evaluateStanzaTransportLoopTick({
        transportTime: frozen,
        duration: reported,
        loopMode: 'loopAll',
        segments: [seg(0, 0, 90)],
        skipped: {},
        selectionSpan: null,
        previousTransportTime: prev,
        stalledFrames: stalled,
        userEnteredSectionId: null,
      });
    }
    expect(result.wrapSeekTarget).toBeNull();
  });

  it('does not wrap loopAll at a short fingerprint duration while sections extend further', () => {
    const reported = 170;
    const frozen = reported - STANZA_LOOP_WRAP_TOLERANCE_SEC * 0.25;
    let prev: number | null = frozen - 0.01;
    let stalled = 0;
    let result = evaluateStanzaTransportLoopTick({
      transportTime: frozen,
      duration: reported,
      loopMode: 'loopAll',
      segments: [seg(0, 0, 200)],
      skipped: undefined,
      selectionSpan: null,
      previousTransportTime: prev,
      stalledFrames: stalled,
      userEnteredSectionId: null,
    });
    for (let i = 0; i < 6; i++) {
      prev = result.nextPreviousTransportTime;
      stalled = result.nextStalledFrames;
      result = evaluateStanzaTransportLoopTick({
        transportTime: frozen,
        duration: reported,
        loopMode: 'loopAll',
        segments: [seg(0, 0, 200)],
        skipped: undefined,
        selectionSpan: null,
        previousTransportTime: prev,
        stalledFrames: stalled,
        userEnteredSectionId: null,
      });
    }
    expect(result.wrapSeekTarget).toBeNull();
  });

  it('wraps loopSelection immediately when transport passes the playable end (even while advancing)', () => {
    const result = evaluateStanzaTransportLoopTick({
      transportTime: 29.99,
      duration: 50,
      loopMode: 'loopSelection',
      segments,
      skipped: undefined,
      selectionSpan: { start: 20, end: 30 },
      previousTransportTime: 29.96,
      stalledFrames: 0,
      userEnteredSectionId: null,
    });
    expect(result.wrapSeekTarget).toBe(20);
  });

  it('wraps loopSelection at the playable end, not the skipped marker span end', () => {
    const playableEnd = 30 - 0.02;
    const result = evaluateStanzaTransportLoopTick({
      transportTime: playableEnd - STANZA_LOOP_WRAP_TOLERANCE_SEC * 0.25,
      duration: 50,
      loopMode: 'loopSelection',
      segments,
      skipped: { 'seg-3': true, 'seg-4': true },
      selectionSpan: { start: 20, end: 50 },
      previousTransportTime: playableEnd - 0.1,
      stalledFrames: 0,
      userEnteredSectionId: null,
    });
    expect(result.wrapSeekTarget).toBe(20);
  });
});

describe('loop wrap coalescing (characterization)', () => {
  it('documents that duplicate wrap entry points must share a guard', () => {
    const guard = createStanzaLoopWrapGuard(100);
    const rafWrap = guard.tryPerform(500);
    const endedWrap = guard.tryPerform(520);
    expect(rafWrap).toBe(true);
    expect(endedWrap).toBe(false);
  });
});
