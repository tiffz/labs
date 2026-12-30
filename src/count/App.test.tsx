// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import App from './App';
import { listProfiles, saveProfile } from './storage/pulseStorage';

/**
 * App wiring tests for Count Me In — the most timing-critical app.
 *
 * The engine itself is covered by the shared MetronomeEngine suites (grid, tempo
 * change, OfflineAudioContext render regression). These tests pin the *wiring*:
 * every control in the shell must forward to the right engine call with the
 * right arguments, because a silent wiring break (e.g. a stale closure) would
 * pass all engine unit tests while the UI does nothing.
 */

type EngineCall = { method: string; args: unknown[] };

const engineCalls: EngineCall[] = [];
let startConfigs: Array<Record<string, unknown>> = [];

vi.mock('./engine/MetronomeEngine', () => {
  class MockMetronomeEngine {
    onBeat(...args: unknown[]) {
      engineCalls.push({ method: 'onBeat', args });
    }
    async start(config: Record<string, unknown>) {
      engineCalls.push({ method: 'start', args: [config] });
      startConfigs.push(config);
    }
    stop() {
      engineCalls.push({ method: 'stop', args: [] });
    }
    setTempo(bpm: number) {
      engineCalls.push({ method: 'setTempo', args: [bpm] });
    }
    setTimeSignature(...args: unknown[]) {
      engineCalls.push({ method: 'setTimeSignature', args });
    }
    setSubdivisionVolumes(...args: unknown[]) {
      engineCalls.push({ method: 'setSubdivisionVolumes', args });
    }
    setSubdivisionLevel(...args: unknown[]) {
      engineCalls.push({ method: 'setSubdivisionLevel', args });
    }
    setVoiceGain(...args: unknown[]) {
      engineCalls.push({ method: 'setVoiceGain', args });
    }
    setClickGain(...args: unknown[]) {
      engineCalls.push({ method: 'setClickGain', args });
    }
    setDrumGain(...args: unknown[]) {
      engineCalls.push({ method: 'setDrumGain', args });
    }
    setChannelVoiceMutes(...args: unknown[]) {
      engineCalls.push({ method: 'setChannelVoiceMutes', args });
    }
    setChannelClickMutes(...args: unknown[]) {
      engineCalls.push({ method: 'setChannelClickMutes', args });
    }
    setChannelDrumMutes(...args: unknown[]) {
      engineCalls.push({ method: 'setChannelDrumMutes', args });
    }
    setPerBeatVolumes(...args: unknown[]) {
      engineCalls.push({ method: 'setPerBeatVolumes', args });
    }
    setVoiceMode(...args: unknown[]) {
      engineCalls.push({ method: 'setVoiceMode', args });
    }
  }
  return { MetronomeEngine: MockMetronomeEngine };
});

function callsFor(method: string): EngineCall[] {
  return engineCalls.filter((c) => c.method === method);
}

/** The engine is created lazily on first play; live setters forward only after that. */
async function startPlayback(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'Play' }));
  await waitFor(() => expect(callsFor('start').length).toBeGreaterThan(0));
}

describe('Count App engine wiring', () => {
  beforeEach(() => {
    engineCalls.length = 0;
    startConfigs = [];
    window.localStorage.clear();
    window.history.replaceState(null, '', '/count/');
  });

  it('PLAY starts the engine with the current settings and STOP stops it', async () => {
    render(<App />);

    await startPlayback();
    const config = startConfigs[0];
    expect(config.bpm).toBe(120);
    expect(config.timeSignature).toEqual({ numerator: 4, denominator: 4 });
    // Beat callback wired before start so the first beat paints.
    expect(engineCalls.findIndex((c) => c.method === 'onBeat')).toBeLessThan(
      engineCalls.findIndex((c) => c.method === 'start'),
    );

    const stopButton = await screen.findByRole('button', { name: 'Stop' });
    fireEvent.click(stopButton);
    expect(callsFor('stop')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
  });

  it('spacebar toggles playback like the play button', async () => {
    render(<App />);

    // Wait for the keydown listener (depends on handlePlay) before pressing Space —
    // under full-suite load a fixed 50ms sleep was flaky on CI.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy());
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    await waitFor(() => {
      expect(callsFor('start')).toHaveLength(1);
      expect(callsFor('onBeat').length).toBeGreaterThan(0);
    });
    // Listener re-binds after playing flips; wait for Stop before the second press.
    await screen.findByRole('button', { name: 'Stop' });
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    await waitFor(() => expect(callsFor('stop')).toHaveLength(1));
  });

  it('BPM edits forward to engine.setTempo', async () => {
    render(<App />);
    await startPlayback();

    // Count uses a first-class BPM control (display → edit), not shared BpmInput.
    fireEvent.click(screen.getByTitle('Click to type a BPM'));
    const bpmInput = screen.getByRole('spinbutton', { name: 'BPM value' });
    fireEvent.change(bpmInput, { target: { value: '95' } });
    fireEvent.keyDown(bpmInput, { key: 'Enter' });

    await waitFor(() => {
      const tempoCalls = callsFor('setTempo');
      expect(tempoCalls.length).toBeGreaterThan(0);
      expect(tempoCalls[tempoCalls.length - 1].args).toEqual([95]);
    });
  });

  it('exposes always-visible common BPM presets (not a BpmInput dropdown)', async () => {
    render(<App />);
    await startPlayback();
    // COMMON_BPMS chips must be in the document without opening a menu.
    fireEvent.click(screen.getByRole('button', { name: '80' }));
    await waitFor(() => {
      const tempoCalls = callsFor('setTempo');
      expect(tempoCalls.at(-1)?.args).toEqual([80]);
    });
    expect(screen.getByRole('button', { name: '÷2' })).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'BPM slider' })).toBeInTheDocument();
  });

  it('time-signature preset forwards to engine.setTimeSignature', async () => {
    render(<App />);
    await startPlayback();

    fireEvent.click(screen.getByRole('button', { name: '3/4' }));

    const tsCalls = callsFor('setTimeSignature');
    expect(tsCalls.length).toBeGreaterThan(0);
    expect(tsCalls[tsCalls.length - 1].args[0]).toEqual({ numerator: 3, denominator: 4 });
  });

  it('voice / click / drum toggles forward gains to the engine', async () => {
    render(<App />);
    await startPlayback();

    fireEvent.click(screen.getByRole('button', { name: /unmute voice/i }));
    expect(callsFor('setVoiceGain').at(-1)?.args).toEqual([1]);

    // Click starts ON (0.5) → toggling mutes it.
    fireEvent.click(screen.getByRole('button', { name: /\bmute click/i }));
    expect(callsFor('setClickGain').at(-1)?.args).toEqual([0]);

    fireEvent.click(screen.getByRole('button', { name: /unmute drum/i }));
    expect(callsFor('setDrumGain').at(-1)?.args).toEqual([0.7]);
  });

  it('counting-style radio forwards to engine.setVoiceMode', async () => {
    render(<App />);
    await startPlayback();

    fireEvent.click(screen.getByRole('radio', { name: 'Ta ka di mi' }));
    expect(callsFor('setVoiceMode').at(-1)?.args).toEqual(['takadimi']);
  });

  it('URL params seed the initial engine start config', async () => {
    window.history.replaceState(null, '', '/count/?bpm=90&ts=7-8&sub=2&vm=takadimi&bg=2.2.3');
    render(<App />);

    await startPlayback();
    const config = startConfigs[0];
    expect(config.bpm).toBe(90);
    expect(config.timeSignature).toEqual({ numerator: 7, denominator: 8 });
    expect(config.voiceMode).toBe('takadimi');
    // `bg` URL values are dot-separated and parse to "+"-joined groupings.
    expect(config.beatGrouping).toBe('2+2+3');
  });

  it('keeps VOICE on after a reload', async () => {
    const first = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /unmute voice/i }));
    await waitFor(() => expect(window.location.hash).toContain('g100-50-0'));
    first.unmount();

    render(<App />);
    expect(screen.getByRole('button', { name: /\bmute voice/i })).toBeInTheDocument();
  });

  it('restores the subdivision from the last session', async () => {
    const first = render(<App />);
    fireEvent.click(screen.getByRole('radio', { name: 'Subdivide: Sw♪' }));
    first.unmount();
    window.history.replaceState(null, '', '/count/');

    render(<App />);
    await startPlayback();
    expect(startConfigs[0].subdivisionLevel).toBe('swing8');
  });

  it('ignores a saved subdivision the time signature does not offer', async () => {
    window.localStorage.setItem(
      'pulse:last-session',
      JSON.stringify({
        bpm: 100,
        timeSignature: { numerator: 7, denominator: 8 },
        volumes: { accent: 1, quarter: 0.8, eighth: 0.6, sixteenth: 0 },
        subdivisionLevel: 'swing8',
      }),
    );
    render(<App />);
    await startPlayback();
    expect(startConfigs[0].subdivisionLevel).toBe(2);
  });

  it('coerces an unsupported URL subdivision so a valid button is active', async () => {
    window.history.replaceState(null, '', '/count/?bpm=100&ts=6-8&sub=3');
    render(<App />);
    expect(screen.getByRole('radio', { name: 'Subdivide: ♪' })).toHaveAttribute('aria-checked', 'true');
    await startPlayback();
    expect(startConfigs[0].subdivisionLevel).toBe(2);
  });

  it('preserves subdivision meaning when switching between /4 and /8 meters', async () => {
    window.history.replaceState(null, '', '/count/?bpm=100&ts=4-4&sub=2');
    render(<App />);
    await startPlayback();

    // 4/4 "÷2" (level 2) → 6/8 must stay "÷2" (level 4), not flip to "♪" (no subdivision).
    fireEvent.click(screen.getByRole('button', { name: '6/8' }));
    expect(screen.getByRole('radio', { name: 'Subdivide: ÷2' })).toHaveAttribute('aria-checked', 'true');
    expect(callsFor('setSubdivisionLevel').at(-1)?.args).toEqual([4]);
    // And the sixteenth channel that drives 6/8 "÷2" must not stay muted at 0.
    expect(callsFor('setSubdivisionVolumes').at(-1)?.args[0]).toMatchObject({ sixteenth: 0.3 });

    // Switching to "♪" (no subdivision, level 2) in 6/8 and back to 4/4 must keep no subdivision ("♩", level 1).
    fireEvent.click(screen.getByRole('radio', { name: 'Subdivide: ♪' }));
    fireEvent.click(screen.getByRole('button', { name: '4/4' }));
    expect(screen.getByRole('radio', { name: 'Subdivide: ♩' })).toHaveAttribute('aria-checked', 'true');
    expect(callsFor('setSubdivisionLevel').at(-1)?.args).toEqual([1]);

    // And "♩" (no subdivision) in 4/4 → 6/8 stays "♪" (no subdivision, level 2).
    fireEvent.click(screen.getByRole('button', { name: '6/8' }));
    expect(screen.getByRole('radio', { name: 'Subdivide: ♪' })).toHaveAttribute('aria-checked', 'true');
    expect(callsFor('setSubdivisionLevel').at(-1)?.args).toEqual([2]);
  });

  // Text lookups, not roles: a role query over the open popover is slow enough to time out in a
  // loaded full run.
  function openProfiles() {
    fireEvent.click(screen.getByText(/^PROFILES/));
  }

  async function loadButtonFor(name: string) {
    const label = await screen.findByText(name);
    return within(label.closest<HTMLElement>('.pulse-profile-item')!).getByText('LOAD');
  }

  it('saves the subdivision with a profile', async () => {
    window.history.replaceState(null, '', '/count/?bpm=108&ts=4-4&sub=swing8');
    render(<App />);
    openProfiles();
    fireEvent.change(await screen.findByLabelText('Profile name'), {
      target: { value: 'Swing tune' },
    });
    fireEvent.click(screen.getByText('SAVE'));
    await loadButtonFor('Swing tune');

    const saved = (await listProfiles()).find((p) => p.name === 'Swing tune');
    expect(saved?.subdivisionLevel).toBe('swing8');
  });

  it('loads the subdivision of a profile, in the UI and in the running engine', async () => {
    await saveProfile('Shuffle', {
      bpm: 108,
      timeSignature: { numerator: 4, denominator: 4 },
      volumes: { accent: 1, quarter: 0.8, eighth: 0.6, sixteenth: 0 },
      subdivisionLevel: 'swing8',
    });
    window.history.replaceState(null, '', '/count/?bpm=90&ts=4-4&sub=2');
    render(<App />);
    await startPlayback();
    openProfiles();
    fireEvent.click(await loadButtonFor('Shuffle'));

    expect(callsFor('setSubdivisionLevel').at(-1)?.args).toEqual(['swing8']);
    await waitFor(() => expect(window.location.search).toContain('sub=swing8'));
  });

  it('a profile saved before subdivisions were stored keeps the current one when it fits', async () => {
    const volumes = { accent: 1, quarter: 0.8, eighth: 0.6, sixteenth: 0.3 };
    await saveProfile('Old four', {
      bpm: 70, timeSignature: { numerator: 4, denominator: 4 }, volumes,
    });
    await saveProfile('Old seven', {
      bpm: 70, timeSignature: { numerator: 7, denominator: 8 }, volumes,
    });
    window.history.replaceState(null, '', '/count/?bpm=90&ts=4-4&sub=swing8');
    render(<App />);
    await startPlayback();

    openProfiles();
    fireEvent.click(await loadButtonFor('Old four'));
    expect(callsFor('setSubdivisionLevel').at(-1)?.args).toEqual(['swing8']);
    await waitFor(() => expect(screen.queryByText('SONG PROFILES')).toBeNull());

    // 7/8 has no swing option, so it falls back to plain eighths.
    openProfiles();
    fireEvent.click(await loadButtonFor('Old seven'));
    expect(callsFor('setSubdivisionLevel').at(-1)?.args).toEqual([2]);
  });

  it('GROUPING shows the loaded profile, not the text typed before', async () => {
    await saveProfile('Aksak', {
      bpm: 126,
      timeSignature: { numerator: 7, denominator: 8 },
      volumes: { accent: 1, quarter: 0.8, eighth: 0.6, sixteenth: 0 },
      beatGrouping: '2+2+3',
    });
    window.history.replaceState(null, '', '/count/?bpm=90&ts=7-8&sub=2&bg=3.2.2');
    render(<App />);
    openProfiles();
    fireEvent.click(await loadButtonFor('Aksak'));

    await waitFor(() =>
      expect(screen.getByLabelText('Beat grouping')).toHaveValue('2+2+3'),
    );
  });

  it('Space works a control reached with Tab, and still plays after a mouse click', async () => {
    render(<App />);
    const voice = screen.getByRole('button', { name: /unmute voice/i });

    fireEvent.keyDown(document.body, { key: 'Tab', code: 'Tab' });
    voice.focus();
    // `true` means nobody cancelled the key, so the browser will press the button.
    expect(fireEvent.keyDown(voice, { key: ' ', code: 'Space' })).toBe(true);
    expect(callsFor('start')).toHaveLength(0);

    fireEvent.pointerDown(voice);
    expect(fireEvent.keyDown(voice, { key: ' ', code: 'Space' })).toBe(false);
    await waitFor(() => expect(callsFor('start')).toHaveLength(1));
  });
});
