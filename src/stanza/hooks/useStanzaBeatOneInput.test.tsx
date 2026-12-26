// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { clampBeatOneOffsetSec } from '../utils/stanzaMetronome';
import { useStanzaBeatOneInput } from './useStanzaBeatOneInput';

/** 120 BPM: a bar is 2 s. */
function setup(startSec = 0.504, scopeLengthSec = 30) {
  const saved = vi.fn();
  function Box() {
    const [offsetSec, setOffsetSec] = useState(startSec);
    const input = useStanzaBeatOneInput({
      offsetSec,
      bpm: 120,
      scopeLengthSec,
      onOffsetChange: (sec) => {
        saved(sec);
        setOffsetSec(sec);
      },
    });
    return <input {...input} />;
  }
  render(<Box />);
  const box = screen.getByRole('textbox') as HTMLInputElement;
  fireEvent.focus(box);
  return { box, saved, type: (value: string) => fireEvent.change(box, { target: { value } }) };
}

describe('useStanzaBeatOneInput', () => {
  it('never hands over a value outside the scope, and shows the limit on blur', () => {
    const { box, saved, type } = setup();
    type('99999999');
    expect(saved).toHaveBeenLastCalledWith(30);
    expect(box.value).toBe('99999999');
    fireEvent.blur(box);
    expect(box.value).toBe('30000');

    fireEvent.focus(box);
    type('-99999');
    expect(saved).toHaveBeenLastCalledWith(-2);
    fireEvent.blur(box);
    expect(box.value).toBe('-2000');
  });

  it.each(['', '-', '12abc'])('puts back the starting value for %j', (raw) => {
    const { box, saved, type } = setup();
    type('5');
    type(raw);
    expect(saved).toHaveBeenLastCalledWith(0.504);
    expect(box.value).toBe(raw);
    fireEvent.blur(box);
    expect(box.value).toBe('504');
  });

  it('leaves the typed text alone while each value is saved', () => {
    const { box, saved, type } = setup(0);
    type('0504');
    expect(saved).toHaveBeenLastCalledWith(0.504);
    expect(box.value).toBe('0504');
  });

  it('saves nothing when nothing changed', () => {
    const { box, saved } = setup();
    fireEvent.blur(box);
    expect(saved).not.toHaveBeenCalled();
  });
});

describe('clampBeatOneOffsetSec', () => {
  it('allows a full bar in a section shorter than one', () => {
    expect(clampBeatOneOffsetSec(1.8, 120, 0.5)).toBe(1.8);
    expect(clampBeatOneOffsetSec(5, 120, 0.5)).toBe(2);
  });
  it('sets no upper limit until the length is known', () => {
    expect(clampBeatOneOffsetSec(45, 120, 0)).toBe(45);
  });
});
