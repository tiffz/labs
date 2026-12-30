import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MEDIA_SLAVED_LOOK_AHEAD_SEC } from './clocks';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

/**
 * Class-level guard for `reactive-audio`:
 * 1. Every Stanza media host (YouTube and local `<audio>`/`<video>`) must tick accompaniment
 *    directly on player start/playing reports instead of waiting for the next animation frame.
 * 2. Media-slaved schedulers share a foreground look-ahead horizon >= 0.5 s so a main-thread
 *    stall does not drop beats.
 * 3. Encore/chart clicks scale their look-ahead with chord bar duration so clicks are never
 *    queued on a shorter horizon than the chords beside them.
 */
describe('reactive-audio class invariants', () => {
  it('keeps the shared media-slaved look-ahead at least 0.5 s', () => {
    expect(MEDIA_SLAVED_LOOK_AHEAD_SEC).toBeGreaterThanOrEqual(0.5);
  });

  it('wires both YouTube and local media hosts in StanzaWorkspace to tickAccompaniment', () => {
    const workspace = fs.readFileSync(
      path.join(REPO_ROOT, 'src/stanza/components/StanzaWorkspace.tsx'),
      'utf8',
    );
    const localMedia = fs.readFileSync(
      path.join(REPO_ROOT, 'src/stanza/components/stanzaWorkspace/StanzaLocalMainMedia.tsx'),
      'utf8',
    );

    expect(workspace).toMatch(/tickAccompaniment\(\);/);
    expect(workspace).toMatch(/onMainPlaying=\{tickAccompaniment\}/);
    expect(localMedia).toMatch(/onPlaying=\{handlePlaying\}/);
  });

  it('preloads Stanza metronome click samples without waiting for tempo or Play', () => {
    const metronomeHook = fs.readFileSync(
      path.join(REPO_ROOT, 'src/shared/audio/platform/hooks/usePlatformMediaMetronome.ts'),
      'utf8',
    );
    const drumHook = fs.readFileSync(
      path.join(REPO_ROOT, 'src/shared/audio/platform/hooks/useMediaTimelineDrumScheduler.ts'),
      'utf8',
    );

    expect(metronomeHook).toMatch(/ensureReady|warm|loadClick/);
    expect(drumHook).toMatch(/MEDIA_SLAVED_LOOK_AHEAD_SEC/);
  });

  it('keeps chart metronome clicks queued at least as far ahead as chords', () => {
    const chartHook = fs.readFileSync(
      path.join(REPO_ROOT, 'src/shared/hooks/useChartChordPlayback.ts'),
      'utf8',
    );
    expect(chartHook).toMatch(/CHART_LOOK_AHEAD_SEC\s*\+\s*measureDurationSec/);
  });
});
