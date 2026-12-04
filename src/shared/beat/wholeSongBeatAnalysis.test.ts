import { describe, expect, it } from 'vitest';
import type { BeatAnalysisResult } from './findTheBeatAnalyzer';
import { calibrationFromBeatAnalysis } from './wholeSongBeatAnalysis';

function mockBeat(overrides: Partial<BeatAnalysisResult> = {}): BeatAnalysisResult {
  return {
    bpm: 120,
    confidence: 0.9,
    confidenceLevel: 'high',
    beats: [],
    musicStartTime: 0,
    musicEndTime: 180,
    offset: 0.1,
    warnings: [],
    tempoRegions: [],
    hasTempoVariance: false,
    detectedGaps: [],
    ...overrides,
  };
}

describe('calibrationFromBeatAnalysis', () => {
  it('uses musicStartTime + offset from track start for whole-song scope', () => {
    const cal = calibrationFromBeatAnalysis(mockBeat({ musicStartTime: 2.5, offset: 0.1 }), 0);
    expect(cal.anchorMediaTime).toBeCloseTo(2.6);
    expect(cal.firstBeatOffsetSec).toBeCloseTo(2.6);
  });

  it('prefers beats[0] over musicStartTime + offset (avoids double-counting)', () => {
    const cal = calibrationFromBeatAnalysis(
      mockBeat({
        musicStartTime: 2.9,
        offset: 2.9,
        beats: [2.9, 3.3, 3.7],
      }),
      0,
    );
    expect(cal.firstBeatOffsetSec).toBeCloseTo(2.9);
    expect(cal.anchorMediaTime).toBeCloseTo(2.9);
  });

  it('reprojects Beat 1 relative to a section start', () => {
    const cal = calibrationFromBeatAnalysis(mockBeat({ musicStartTime: 2.5, offset: 0.1 }), 30);
    expect(cal.firstBeatOffsetSec).toBeCloseTo(-27.4);
    expect(cal.anchorMediaTime).toBeCloseTo(2.6);
  });

  it('keeps tempo to a hundredth of a BPM — a whole-BPM tempo drifts out of phase over a song', () => {
    // 89.82 rounded to 89 drifts 0.8 beats a minute; to 90, 0.85 beats over a 4:41 track.
    const cal = calibrationFromBeatAnalysis(mockBeat({ bpm: 89.8194, beats: [1.345] }), 0);
    expect(cal.bpm).toBe(89.82);
  });
});
