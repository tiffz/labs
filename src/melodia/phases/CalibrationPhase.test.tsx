// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let sing: (midi: number) => void;
vi.mock('../../shared/music/pitch/microphonePitchInput', () => ({
  MicrophonePitchInput: class {
    constructor(callbacks: { onPitchDetected: (midi: number) => void }) {
      sing = callbacks.onPitchDetected;
    }
    start = async () => undefined;
    stop = () => undefined;
  },
}));

import CalibrationPhase from './CalibrationPhase';

async function singFor(ms: number) {
  for (let t = 0; t < ms; t += 50) {
    await act(async () => {
      sing(60);
      await vi.advanceTimersByTimeAsync(50);
    });
  }
}

describe('CalibrationPhase', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => vi.useRealTimers());

  async function startSinging() {
    const onComplete = vi.fn();
    const view = render(<CalibrationPhase onComplete={onComplete} />);
    await act(async () => void fireEvent.click(screen.getAllByRole('button')[0]!));
    await singFor(1500);
    return { onComplete, view };
  }

  it('saves the note you held', async () => {
    const { onComplete } = await startSinging();
    await singFor(15_000);
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ calibrationMidi: 60 }));
  });

  it('does not save a half-sung note after you leave', async () => {
    const { onComplete, view } = await startSinging();
    view.unmount();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(onComplete).not.toHaveBeenCalled();
  });
});
