/**
 * Beat Analyzer using Essentia.js
 *
 * Uses the industry-standard Essentia library (from MTG/UPF) via its WASM port
 * for accurate BPM detection using the RhythmExtractor2013 algorithm.
 *
 * Shared implementation for Find the Beat and Stanza segment analysis.
 */

import { detectTempoEnsemble } from './tempoEnsemble';
import { mergeBeatGrids, snapBeatsToOnsets } from './beatRefinement';
import { fitSteadyBeatGrid, nearestFittedBeat, type SteadyBeatGridFit } from './beatGridFit';
import type { TempoRegion } from './tempoRegions';
import { createDefaultRegion } from './tempoRegions';
import { detectGapsForResync, detectGapOnsets, type GapWithResync } from './gapFermataDetector';
import { runQuickBpmAccuracyTest, formatBpmAccuracyReport } from './bpmAccuracyTest';
import { analyzeTempoVariation } from './sectionalTempoAnalyzer';
import { detectOnsets } from './analysis/onsets';
import { alignBeatGridToDownbeat, resolveBeatOneAnchorTime } from '../audio/downbeatAlignment';
import { devLog } from '../utils/devLog';
import { BEAT_ANALYSIS_SAMPLE_RATE } from './decodeMediaForBeat';
import { getEssentia } from './essentiaSingleton';

export { getEssentia };
// Legacy detectors - DEPRECATED, kept for API compatibility
/** @deprecated Fermata detection is disabled */
export { detectFermatas, mergeFermataRegions } from './experimental/fermataDetector';
/** @deprecated No longer actively maintained */
export { detectTempoChanges, combineTempoRegions } from './experimental/tempoChangeDetector';

export interface BeatAnalysisResult {
  bpm: number;
  confidence: number; // 0-1 confidence level
  confidenceLevel: 'high' | 'medium' | 'low'; // Human-readable confidence
  beats: number[]; // Beat positions in seconds
  musicStartTime: number; // When music actually begins (in seconds)
  musicEndTime: number; // When music actually ends (may be before track ends)
  offset: number; // Offset from start to first beat
  warnings: string[]; // Warnings about detection quality
  /** Detected tempo regions (fermatas, tempo changes, rubato sections) */
  tempoRegions?: TempoRegion[];
  /** Whether the track has any non-steady tempo regions */
  hasTempoVariance?: boolean;
  /** Detected gaps for re-applying adjustments when BPM changes */
  detectedGaps?: GapWithResync[];
}

/**
 * Detect BPM and beat positions using Essentia's RhythmExtractor2013
 */
async function detectBpmWithEssentia(audioBuffer: AudioBuffer): Promise<{
  bpm: number;
  confidence: number;
  beats: number[];
} | null> {
  try {
    if (audioBuffer.sampleRate !== BEAT_ANALYSIS_SAMPLE_RATE) {
      // Essentia's rhythm algorithms hard-code 44.1 kHz; 48 kHz audio silently scales every tempo
      // by 0.91875 with no error and no confidence drop. Fail loudly rather than report a wrong BPM.
      throw new Error(
        `Beat analysis needs ${BEAT_ANALYSIS_SAMPLE_RATE} Hz audio (got ${audioBuffer.sampleRate} Hz).`,
      );
    }
    const essentia = await getEssentia();
    
    // Get mono audio data
    const channelData = audioBuffer.getChannelData(0);
    
    // Convert to Essentia vector format
    const signal = essentia.arrayToVector(channelData);
    
    // Run RhythmExtractor2013 with multifeature method (most accurate)
    // Parameters: signal, maxTempo, method, minTempo
    const result = essentia.RhythmExtractor2013(signal, 220, 'multifeature', 40);
    
    // Extract results
    const bpm = result.bpm;
    const confidence = result.confidence;
    const ticks = essentia.vectorToArray(result.ticks);
    
    // Clean up
    signal.delete();
    result.ticks.delete();
    
    return {
      bpm,
      confidence,
      beats: Array.from(ticks),
    };
  } catch (error) {
    console.warn('Essentia BPM detection failed:', error);
    return null;
  }
}

/**
 * Analyze audio characteristics for additional warnings
 */
function analyzeAudioCharacteristics(audioBuffer: AudioBuffer): {
  energyScore: number;
  warnings: string[];
  isDifficultAudio: boolean;
} {
  const channelData = audioBuffer.getChannelData(0);
  const sampleRate = audioBuffer.sampleRate;
  const warnings: string[] = [];
  let isDifficultAudio = false;

  // Calculate overall energy (RMS)
  let sumSquares = 0;
  for (let i = 0; i < channelData.length; i++) {
    sumSquares += channelData[i] * channelData[i];
  }
  const overallRms = Math.sqrt(sumSquares / channelData.length);

  // Energy scoring
  let energyScore = Math.min(1, overallRms / 0.15);
  if (overallRms < 0.03) {
    warnings.push('Very quiet audio - detection may be less accurate');
    isDifficultAudio = true;
    energyScore = 0.3;
  } else if (overallRms < 0.06) {
    warnings.push('Quiet audio - consider increasing volume');
    isDifficultAudio = true;
    energyScore = 0.5;
  }

  // Analyze dynamic range
  const windowSize = Math.floor(sampleRate * 0.05);
  const numWindows = Math.floor(channelData.length / windowSize);
  const rmsValues: number[] = [];

  for (let i = 0; i < numWindows; i++) {
    let windowSum = 0;
    const start = i * windowSize;
    for (let j = 0; j < windowSize; j++) {
      windowSum += channelData[start + j] * channelData[start + j];
    }
    rmsValues.push(Math.sqrt(windowSum / windowSize));
  }

  const sortedRms = [...rmsValues].sort((a, b) => a - b);
  const lowPercentile = sortedRms[Math.floor(sortedRms.length * 0.1)];
  const highPercentile = sortedRms[Math.floor(sortedRms.length * 0.9)];
  const dynamicRange = highPercentile > 0.001 ? (highPercentile - lowPercentile) / highPercentile : 0;

  if (dynamicRange < 0.2) {
    warnings.push('Low dynamic range - may be ambient or heavily compressed');
    isDifficultAudio = true;
  }

  return { 
    energyScore, 
    warnings,
    isDifficultAudio
  };
}

/**
 * Detect when the music actually starts (skip silence)
 */
function detectMusicStart(audioBuffer: AudioBuffer, threshold: number = 0.01): number {
  const channelData = audioBuffer.getChannelData(0);
  const sampleRate = audioBuffer.sampleRate;
  const windowSize = Math.floor(sampleRate * 0.05);

  for (let i = 0; i < channelData.length - windowSize; i += windowSize) {
    let sumSquares = 0;
    for (let j = 0; j < windowSize; j++) {
      sumSquares += channelData[i + j] * channelData[i + j];
    }
    const rms = Math.sqrt(sumSquares / windowSize);

    if (rms > threshold) {
      return i / sampleRate;
    }
  }

  return 0;
}

/**
 * Detect when the music actually ends (find trailing silence)
 * Scans from the end of the audio backward to find where music stops.
 * 
 * @param audioBuffer - The audio to analyze
 * @param threshold - RMS threshold for "silence" (default 0.01)
 * @param minSilenceDuration - Minimum silence duration to count as "end of music" (default 2 seconds)
 * @returns The time when music ends (may be less than track duration)
 */
function detectMusicEnd(
  audioBuffer: AudioBuffer,
  threshold: number = 0.01,
  minSilenceDuration: number = 2.0
): number {
  const channelData = audioBuffer.getChannelData(0);
  const sampleRate = audioBuffer.sampleRate;
  const windowSize = Math.floor(sampleRate * 0.05); // 50ms windows
  const duration = audioBuffer.duration;
  
  // Scan from end backwards to find where music stops
  let silenceStart = duration;
  let consecutiveSilentWindows = 0;
  const requiredSilentWindows = Math.ceil(minSilenceDuration / 0.05);
  
  for (let i = channelData.length - windowSize; i >= 0; i -= windowSize) {
    let sumSquares = 0;
    for (let j = 0; j < windowSize; j++) {
      sumSquares += channelData[i + j] * channelData[i + j];
    }
    const rms = Math.sqrt(sumSquares / windowSize);
    
    if (rms <= threshold) {
      consecutiveSilentWindows++;
      silenceStart = i / sampleRate;
    } else {
      // Found audio - check if we had enough silence after this
      if (consecutiveSilentWindows >= requiredSilentWindows) {
        // Music ends here (at the start of the trailing silence)
        return silenceStart;
      }
      // Reset - not enough trailing silence yet
      consecutiveSilentWindows = 0;
      silenceStart = (i + windowSize) / sampleRate;
    }
  }
  
  // If we got here, the whole track might be silent (unlikely) or no trailing silence
  return duration;
}

/**
 * Generate beat positions from BPM and duration (fallback)
 */
function generateBeats(
  bpm: number,
  duration: number,
  startOffset: number = 0
): number[] {
  const beatInterval = 60 / bpm;
  const beats: number[] = [];

  let beatTime = startOffset;
  while (beatTime < duration) {
    beats.push(beatTime);
    beatTime += beatInterval;
  }

  return beats;
}

/**
 * Calculate confidence level from Essentia's confidence score
 */
function calculateConfidenceLevel(
  essentiaConfidence: number,
  audioCharacteristics: { energyScore: number; isDifficultAudio: boolean }
): { confidence: number; level: 'high' | 'medium' | 'low' } {
  // Essentia confidence is typically 0-5+ range, normalize to 0-1
  // Higher values indicate more consistent beat detection
  const normalizedConfidence = Math.min(1, essentiaConfidence / 5);
  
  // Factor in audio quality
  const audioQualityFactor = audioCharacteristics.energyScore;
  let finalConfidence = normalizedConfidence * 0.7 + audioQualityFactor * 0.3;
  
  // Cap for difficult audio
  if (audioCharacteristics.isDifficultAudio) {
    finalConfidence = Math.min(finalConfidence, 0.6);
  }

  let level: 'high' | 'medium' | 'low';
  if (finalConfidence >= 0.7) {
    level = 'high';
  } else if (finalConfidence >= 0.4) {
    level = 'medium';
  } else {
    level = 'low';
  }

  return { confidence: finalConfidence, level };
}

/** Progress callback type for analysis */
export type AnalysisProgressCallback = (
  stage: string,
  progress: number // 0-100
) => void;

/**
 * Yield to the main thread to prevent UI freezing
 */
function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Analyze audio buffer for BPM and beat information
 * Uses ensemble of Essentia.js algorithms for improved accuracy
 * 
 * @param audioBuffer The audio buffer to analyze
 * @param onProgress Optional callback for progress updates
 */
export async function analyzeBeat(
  audioBuffer: AudioBuffer,
  onProgress?: AnalysisProgressCallback
): Promise<BeatAnalysisResult> {
  const reportProgress = (stage: string, progress: number) => {
    if (onProgress) {
      onProgress(stage, progress);
    }
  };

  reportProgress('Analyzing audio characteristics', 5);
  await yieldToMainThread();
  
  // Analyze audio characteristics first
  const audioCharacteristics = analyzeAudioCharacteristics(audioBuffer);
  const warnings = [...audioCharacteristics.warnings];

  reportProgress('Detecting music boundaries', 10);
  await yieldToMainThread();
  
  // Detect when music starts and ends
  const musicStartTime = detectMusicStart(audioBuffer);
  const musicEndTime = detectMusicEnd(audioBuffer);
  
  if (musicStartTime > 1) {
    warnings.push(`Music starts ${musicStartTime.toFixed(1)}s into the track`);
  }
  if (musicEndTime < audioBuffer.duration - 2) {
    warnings.push(`Music ends at ${musicEndTime.toFixed(1)}s (track is ${audioBuffer.duration.toFixed(1)}s)`);
  }

  let finalBpm: number;
  let confidence: number;
  let confidenceLevel: 'high' | 'medium' | 'low';
  let beats: number[];
  let offset: number;
  let steadyFit: SteadyBeatGridFit | null = null;

  reportProgress('Detecting tempo', 20);
  await yieldToMainThread();
  
  // Use ensemble detection for better accuracy
  const ensembleResult = await detectTempoEnsemble(audioBuffer);
  warnings.push(...ensembleResult.warnings);
  
  reportProgress('Processing beat grid', 50);

  if (ensembleResult.consensusBpm > 0 && ensembleResult.confidence > 0) {
    finalBpm = ensembleResult.consensusBpm;

    steadyFit = fitSteadyBeatGrid(ensembleResult.bestBeats, finalBpm);
    // Same metrical level only: the fit refines the tempo, it does not get to pick an octave.
    if (steadyFit && Math.abs(steadyFit.bpm / finalBpm - 1) > 0.03) steadyFit = null;

    if (steadyFit) {
      // The tracker held one tempo for the whole song: its least-squares line is the
      // metronome grid with the least phase error, to a hundredth of a BPM.
      finalBpm = Math.round(steadyFit.bpm * 100) / 100;
      beats = generateBeats(finalBpm, audioBuffer.duration, steadyFit.phase);
    } else {
      // Merge beat grids from multiple algorithms
      beats = mergeBeatGrids(ensembleResult.estimates, finalBpm, audioBuffer.duration);

      // Snap to onsets if agreement is moderate or strong
      if (ensembleResult.agreement !== 'weak' && beats.length > 0) {
        beats = await snapBeatsToOnsets(beats, audioBuffer);
      }
    }

    offset = beats.length > 0 ? beats[0] : 0;

    // Log beat grid info for debugging
    devLog(`[BeatAnalyzer] First 5 beats: ${beats.slice(0, 5).map(b => b.toFixed(2)).join(', ')}`);
    devLog(`[BeatAnalyzer] Beat interval: ${(60/finalBpm).toFixed(3)}s, Offset: ${offset.toFixed(3)}s`);

    // Calculate confidence level
    confidence = ensembleResult.confidence;
    if (audioCharacteristics.isDifficultAudio) {
      confidence = Math.min(confidence, 0.6);
    }

    if (confidence >= 0.7 && ensembleResult.agreement === 'strong') {
      confidenceLevel = 'high';
    } else if (confidence >= 0.4 || ensembleResult.agreement === 'moderate') {
      confidenceLevel = 'medium';
    } else {
      confidenceLevel = 'low';
    }

    // Add warnings based on agreement
    if (ensembleResult.agreement === 'weak') {
      warnings.push('Tempo algorithms disagree - verify manually');
    }
    if (confidenceLevel === 'low') {
      warnings.push('Low detection confidence - manually verify tempo');
    }

  } else {
    // Fallback to single algorithm if ensemble fails
    const essentiaResult = await detectBpmWithEssentia(audioBuffer);

    if (essentiaResult) {
      finalBpm = Math.round(essentiaResult.bpm);
      beats = essentiaResult.beats;

      const confidenceResult = calculateConfidenceLevel(
        essentiaResult.confidence,
        audioCharacteristics
      );
      confidence = confidenceResult.confidence;
      confidenceLevel = confidenceResult.level;

      if (confidenceLevel === 'low') {
        warnings.push('Low detection confidence - manually verify tempo');
      }
    } else {
      // Final fallback
      finalBpm = 120;
      offset = 0;
      beats = generateBeats(finalBpm, audioBuffer.duration, offset);
      confidence = 0.1;
      confidenceLevel = 'low';
      warnings.push('Detection failed - using default 120 BPM');
    }
  }

  // Re-phase Beat 1 near music start. Essentia beat ticks often land on the
  // correct BPM but the wrong grid phase (sometimes many seconds into the track).
  reportProgress('Aligning beat grid', 52);
  await yieldToMainThread();

  let alignedMusicStartTime = musicStartTime;
  try {
    const currentBeatOne = steadyFit
      ? nearestFittedBeat(steadyFit, musicStartTime + steadyFit.period / 2 - 1e-6)
      : beats.length > 0 ? beats[0] : musicStartTime;
    const resolution = resolveBeatOneAnchorTime(
      audioBuffer,
      finalBpm,
      musicStartTime,
      currentBeatOne,
      4,
    );

    if (resolution.realigned || resolution.confidence >= 0.4) {
      alignedMusicStartTime = resolution.beatOneTime;

      if (resolution.hasPickup) {
        warnings.push('Detected pickup notes - beat 1 adjusted');
      } else if (resolution.realigned && currentBeatOne > musicStartTime + 60 / finalBpm) {
        warnings.push('Beat 1 re-aligned to opening onsets (tempo grid phase was late)');
      }

      if (Math.abs(alignedMusicStartTime - currentBeatOne) > 0.02) {
        devLog(
          `[BeatAnalyzer] Beat 1 adjusted from ${currentBeatOne.toFixed(3)}s to ${alignedMusicStartTime.toFixed(3)}s`,
        );
        const beatInterval = 60 / finalBpm;
        beats = [];
        let beatTime = alignedMusicStartTime;
        while (beatTime < audioBuffer.duration) {
          beats.push(beatTime);
          beatTime += beatInterval;
        }
      }
    } else {
      // Legacy pickup-only path when phase is already near music start.
      const alignment = alignBeatGridToDownbeat(audioBuffer, finalBpm, musicStartTime, 4);
      if (alignment.confidence >= 0.4 && alignment.hasPickup) {
        alignedMusicStartTime = alignment.alignedStartTime;
        warnings.push('Detected pickup notes - beat 1 adjusted');
        const beatInterval = 60 / finalBpm;
        beats = [];
        let beatTime = alignedMusicStartTime;
        while (beatTime < audioBuffer.duration) {
          beats.push(beatTime);
          beatTime += beatInterval;
        }
      }
    }
  } catch (err) {
    console.warn('[BeatAnalyzer] Downbeat alignment failed:', err);
  }

  if (steadyFit) {
    // The opening-onset heuristics may choose WHICH beat is 1, but the phase was measured
    // across the whole song — far more precisely than a few opening onsets can — so Beat 1
    // stays on the fitted grid.
    alignedMusicStartTime = nearestFittedBeat(steadyFit, alignedMusicStartTime);
    beats = generateBeats(finalBpm, audioBuffer.duration, alignedMusicStartTime);
  }

  // Analyze tempo variation to warn users about rubato, fermatas, or
  // inconsistent beat onsets that make metronome alignment difficult.
  try {
    const onsets = detectOnsets(audioBuffer, { preset: 'analysis' });
    if (onsets.length > 20) {
      const tempoReport = analyzeTempoVariation(onsets, audioBuffer.duration, finalBpm);

      if (typeof window !== 'undefined' && import.meta.env?.DEV) {
        devLog('\n' + tempoReport.detailedAnalysis);
        devLog(`\n${tempoReport.recommendation}\n`);
      }

      if (tempoReport.hasVariableTempo) {
        warnings.push(
          `This recording appears to have tempo fluctuations (±${tempoReport.variationPercent.toFixed(0)}%, ` +
          `${tempoReport.tempoRange.min}–${tempoReport.tempoRange.max} BPM). ` +
          `It may be difficult to match a steady metronome to this music — ` +
          `the performer may be using rubato, fermatas, or an inconsistent tempo.`
        );
      }
    }
  } catch (err) {
    console.warn('[BeatAnalyzer] Onset-based tempo analysis failed:', err);
  }

  // Detect gaps and resync beat grid to stay aligned after pauses/fermatas
  reportProgress('Resyncing beat grid', 55);
  await yieldToMainThread();
  
  let detectedGaps: GapWithResync[] = [];
  let gapOnsets: number[] | undefined;
  try {
    gapOnsets = detectGapOnsets(audioBuffer, finalBpm);
    let rawGaps = await detectGapsForResync(audioBuffer, finalBpm, 1.5, gapOnsets);
    
    // Filter out gaps that represent the end of music, not fermatas
    // A gap is "end of music" if:
    // 1. The gap start is after music ends, OR
    // 2. The gap extends past the music end (meaning the music ends during this gap)
    if (musicEndTime < audioBuffer.duration - 1) {
      const gapsBeforeEnd = rawGaps.filter(gap => {
        // Gap starts after music ends - definitely not a fermata
        if (gap.gapStart >= musicEndTime - 1) return false;
        // Gap extends past music end - this is the song ending, not a fermata
        if (gap.gapEnd >= musicEndTime - 0.5) return false;
        return true;
      });
      const filteredCount = rawGaps.length - gapsBeforeEnd.length;
      if (filteredCount > 0) {
        devLog(`[BeatAnalyzer] Filtered ${filteredCount} gap(s) at end of music (music ends at ${musicEndTime.toFixed(1)}s)`);
      }
      rawGaps = gapsBeforeEnd;
    }
    
    // A steady fit already proved the grid never drifts, so there is nothing to resync.
    detectedGaps = steadyFit ? [] : rawGaps;
    if (detectedGaps.length > 0) {
      beats = adjustBeatsForGaps(beats, detectedGaps);
      warnings.push(`Resynced beat grid after ${detectedGaps.length} gap(s)`);
    }
  } catch (err) {
    console.warn('[analyzeBeat] Gap resync failed:', err);
  }

  // Fermata/rubato detection is disabled — it produced too many false positives.
  // The pipeline now always uses a single steady tempo region.
  const tempoRegions: TempoRegion[] = [createDefaultRegion(finalBpm, musicEndTime)];
  const hasTempoVariance = false;
  
  reportProgress('Complete', 100);

  // Run BPM accuracy test in background (non-blocking) - only in development
  const isDev = typeof import.meta !== 'undefined' && (import.meta as ImportMeta).env?.DEV;
  if (isDev) {
    runQuickBpmAccuracyTest(audioBuffer, finalBpm, confidence, []).then(result => {
      devLog('\n' + formatBpmAccuracyReport(result));
    }).catch(err => {
      console.warn('[BpmAccuracy] Test failed:', err);
    });
  }

  const beatOneTime = beats.length > 0 ? beats[0] : alignedMusicStartTime;
  offset = beatOneTime - alignedMusicStartTime;

  return {
    bpm: finalBpm,
    confidence,
    confidenceLevel,
    beats,
    musicStartTime: alignedMusicStartTime,
    musicEndTime,
    offset,
    warnings,
    tempoRegions,
    hasTempoVariance,
    detectedGaps,
  };
}


/**
 * Adjust beat positions to account for gaps (fermatas/pauses)
 * 
 * When there's a gap in the music (like a fermata), the beat grid continues
 * mathematically but the music pauses. This causes all subsequent beats to be
 * out of sync. This function shifts beats after each gap to realign with
 * where the music actually resumes.
 */
export function adjustBeatsForGaps(
  beats: number[],
  gaps: GapWithResync[]
): number[] {
  if (gaps.length === 0 || beats.length === 0) {
    devLog('[BeatAdjust] No gaps or beats to adjust');
    return beats;
  }

  devLog(`[BeatAdjust] Adjusting ${beats.length} beats for ${gaps.length} gap(s)`);

  const adjusted = [...beats];

  // Sort gaps by start time
  const sortedGaps = [...gaps].sort((a, b) => a.gapStart - b.gapStart);

  for (const gap of sortedGaps) {
    // Find the first beat that falls after the gap start
    const firstBeatAfterGapIdx = adjusted.findIndex(b => b > gap.gapStart);
    if (firstBeatAfterGapIdx === -1) {
      devLog(`[BeatAdjust] No beats after gap at ${gap.gapStart.toFixed(2)}s`);
      continue;
    }

    // Where the beat grid thinks the next beat should be
    const expectedBeatTime = adjusted[firstBeatAfterGapIdx];

    // Where music actually resumes (the resync point)
    const actualResyncTime = gap.gapEnd;

    // Calculate shift needed
    const shift = actualResyncTime - expectedBeatTime;

    devLog(`[BeatAdjust] Gap at ${gap.gapStart.toFixed(2)}s: expected beat at ${expectedBeatTime.toFixed(2)}s, music resumes at ${actualResyncTime.toFixed(2)}s, shift=${shift.toFixed(3)}s`);

    // Only shift if the gap is significant (> 100ms)
    if (Math.abs(shift) < 0.1) {
      devLog(`[BeatAdjust] Shift too small (${shift.toFixed(3)}s), skipping`);
      continue;
    }

    // Shift all beats from this point onward
    devLog(`[BeatAdjust] Shifting ${adjusted.length - firstBeatAfterGapIdx} beats by ${shift.toFixed(3)}s`);
    for (let i = firstBeatAfterGapIdx; i < adjusted.length; i++) {
      adjusted[i] += shift;
    }
  }

  return adjusted;
}

// Onset detection is shared via utils/analysis/onsets.ts
