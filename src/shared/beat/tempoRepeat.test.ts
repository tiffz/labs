// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateSyntheticAudio, type SyntheticAudioConfig } from './regression/syntheticAudioGenerator';

/**
 * The same audio must give the same answer, whatever ran before it.
 *
 * Essentia used to keep one WASM heap for the life of the page. What earlier runs left there could
 * double `percival` (a 75 BPM clip read 75 three times, then 150), and its clock-seeded noise moved
 * the multifeature confidence.
 */
const CLIPS: SyntheticAudioConfig[] = [
  { bpm: 75, duration: 6, type: 'drumPattern', seed: 7501 },
  { bpm: 70, duration: 8, type: 'mixed', seed: 7001 },
];

async function analyzeAll(order: readonly number[]) {
  const { detectTempoEnsemble } = await import('./tempoEnsemble');
  const answers = [];
  for (const index of order) {
    const audio = generateSyntheticAudio(CLIPS[index]) as unknown as AudioBuffer;
    answers[index] = await detectTempoEnsemble(audio);
  }
  return answers;
}

describe('tempo detection repeats', () => {
  beforeEach(() => vi.resetModules());

  it('gives one answer per clip, in any order and in a fresh process', async () => {
    const alone = [];
    for (const index of CLIPS.keys()) {
      vi.resetModules();
      alone[index] = (await analyzeAll([index]))[index];
    }

    vi.resetModules();
    expect(await analyzeAll([0, 1]), 'first pass').toEqual(alone);
    expect(await analyzeAll([0, 1]), 'second pass').toEqual(alone);
    expect(await analyzeAll([1, 0]), 'reverse order').toEqual(alone);
  }, 60_000);

  it('gives each analysis an empty heap of its own', async () => {
    // A shared heap can take 30 runs to double a tempo, too many to wait for here.
    const { getEssentia } = await import('./essentiaSingleton');
    const [first, second] = [await getEssentia(), await getEssentia()];
    expect(second.module.HEAPU8.buffer === first.module.HEAPU8.buffer).toBe(false);
  });
});
