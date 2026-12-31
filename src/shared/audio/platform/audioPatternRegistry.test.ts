import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AUDIO_PATTERN_REGISTRY,
  FORBIDDEN_REACTIVE_PATTERNS,
  WALL_CLOCK_FORBIDDEN_FILES,
} from './audioPatternRegistry';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const REPO_ROOT = path.resolve(SRC_ROOT, '..');

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTsFiles(full));
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    if (entry.name.includes('.test.')) continue;
    out.push(full);
  }
  return out;
}

/** Apps that construct an AudioContext for non-musical purposes (no clock or transport). */
const NON_TRANSPORT_AUDIO_APP_EXEMPTIONS: Record<string, string> = {
  corp: 'One-shot UI sound effects in src/corp/wontfix/sound.ts — no rhythm/music transport',
  pitch: 'Microphone pitch analyser and one-shot reference tone — no rhythm/music transport',
};

const AUDIO_APP_SIGNAL =
  /\b(LookAheadAudioScheduler|GridMetronomeScheduler|MetronomeEngine|useChartChordPlayback|useMetronome|PlaybackEngine|AudioPlayer|Soundfont|createSoundfont|DrumAccompaniment|new\s+AudioContext|createBufferSource)\b/;

describe('audioPatternRegistry', () => {
  it('registers every app in src/ that uses audio playback or scheduling', () => {
    const discovered = new Set<string>();
    for (const full of walkTsFiles(SRC_ROOT)) {
      const rel = path.relative(SRC_ROOT, full);
      const app = rel.split(path.sep)[0]!;
      if (app === 'shared' || app === 'ui') continue;
      if (AUDIO_APP_SIGNAL.test(fs.readFileSync(full, 'utf8'))) {
        discovered.add(app);
      }
    }

    // Derived set must never silently collapse to empty.
    expect(discovered.size).toBeGreaterThanOrEqual(10);

    const unregistered = [...discovered]
      .filter((app) => !(app in NON_TRANSPORT_AUDIO_APP_EXEMPTIONS) && !AUDIO_PATTERN_REGISTRY[app])
      .sort();
    expect(unregistered).toEqual([]);
  });

  it('records stanza as the media-slaved reactive poll it actually is', () => {
    // This assertion previously read 'look-ahead-precise' for both schedulers and
    // 'labs-audio-mix-bus' for the bus. Stanza uses NONE of those: the drum and metronome drivers
    // are media-slaved polls built on rAF/timers rather than `LookAheadAudioScheduler`, and there
    // is not a single `LabsAudioMixBus` usage under `src/stanza`. Because this file compares a
    // string literal in the registry to a string literal in the test, it certified the claim and
    // the divergence stayed invisible to CI while a cluster of audio bugs shipped.
    //
    // Keep this row TRUE. It is a description, not an aspiration — if Stanza migrates onto the
    // shared scheduler, change the code first and this row second. The behavioural protection for
    // the properties that actually matter lives in `backgroundPlaybackGuardrails.test.ts`.
    const stanza = AUDIO_PATTERN_REGISTRY.stanza!;
    expect(stanza.clock).toBe('media-timeline');
    expect(stanza.metronomeScheduler).toBe('reactive-poll');
    expect(stanza.drumScheduler).toBe('reactive-poll');
    expect(stanza.mixBus).toBe('legacy-local');
  });

  it('forbids reintroducing reactive Stanza metronome hook in app code', () => {
    const stanzaDir = path.join(SRC_ROOT, 'stanza');
    const violations: string[] = [];

    for (const full of walkTsFiles(stanzaDir)) {
      const text = fs.readFileSync(full, 'utf8');
      for (const forbidden of FORBIDDEN_REACTIVE_PATTERNS) {
        if (text.includes(forbidden)) {
          violations.push(`${path.relative(SRC_ROOT, full)}: ${forbidden}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('keeps every LookAheadAudioScheduler consumer off wall-clock note scheduling (setTimeout/setInterval)', () => {
    const filesToCheck = new Map<string, readonly string[]>();
    for (const { file, patterns } of WALL_CLOCK_FORBIDDEN_FILES) {
      filesToCheck.set(file, patterns);
    }

    const derived = new Set<string>();
    for (const full of walkTsFiles(SRC_ROOT)) {
      const rel = path.relative(SRC_ROOT, full).replace(/\\/g, '/');
      if (
        rel.startsWith('shared/audio/platform/scheduling/') ||
        rel === 'shared/audio/platform/audioPatternRegistry.ts' ||
        rel === 'ui/generatedSharedCatalog.ts'
      ) {
        continue;
      }
      const text = fs.readFileSync(full, 'utf8');
      if (/\bLookAheadAudioScheduler\b/.test(text)) {
        derived.add(rel);
        if (!filesToCheck.has(rel)) {
          filesToCheck.set(rel, ['setInterval(', 'setTimeout(']);
        }
      }
    }

    expect([...derived]).toEqual(
      expect.arrayContaining([
        'midi/store.tsx',
        'shared/audio/platform/hooks/useLookAheadBackingBeat.ts',
        'shared/hooks/useChartChordPlayback.ts',
      ])
    );

    const violations: string[] = [];
    for (const [file, patterns] of filesToCheck) {
      const full = path.join(SRC_ROOT, file);
      const text = fs.readFileSync(full, 'utf8');
      for (const pattern of patterns) {
        if (text.includes(pattern)) {
          violations.push(`${file}: ${pattern} — use LookAheadAudioScheduler, not a wall-clock note timer`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('patches AudioBufferSourceNode.prototype.start in one shared e2e helper only', () => {
    const e2eDir = path.join(REPO_ROOT, 'e2e');
    const patchers: string[] = [];
    for (const full of walkTsFiles(e2eDir)) {
      const text = fs.readFileSync(full, 'utf8');
      if (/AudioBufferSourceNode\.prototype\.start\s*=/.test(text)) {
        patchers.push(path.relative(REPO_ROOT, full).replace(/\\/g, '/'));
      }
    }
    expect(patchers).toEqual(['e2e/helpers/audioBufferTap.ts']);
  });
});
