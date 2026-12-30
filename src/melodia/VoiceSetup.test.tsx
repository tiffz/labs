// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import VoiceSetup from './VoiceSetup';

let hum: (frequency: number) => void;
vi.mock('../shared/music/pitch/microphonePitchInput', () => ({
  MicrophonePitchInput: class {
    constructor(callbacks: { onPitchDetected: (midi: number, level: number, info: { frequency: number }) => void }) {
      hum = (frequency) => callbacks.onPitchDetected(57, 1, { frequency });
    }
    start = async () => undefined;
    stop = () => undefined;
  },
}));

async function humFor(ms: number) {
  for (let t = 0; t < ms; t += 50) {
    await act(async () => {
      hum(220);
      await vi.advanceTimersByTimeAsync(50);
    });
  }
}

describe('VoiceSetup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  async function startHumming() {
    const onDone = vi.fn();
    const view = render(<VoiceSetup onDone={onDone} />);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Hum a note' })));
    await humFor(1500);
    return { onDone, view };
  }

  it('builds a range around the note you hum', async () => {
    const { onDone } = await startHumming();
    await humFor(2000);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith({ low: 53, high: 65 });
  });

  it('saves nothing from a half-hummed note after you leave', async () => {
    const { onDone, view } = await startHumming();
    view.unmount();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onDone).not.toHaveBeenCalled();
  });
});
