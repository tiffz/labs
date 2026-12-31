// @vitest-environment jsdom
import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NumericStepperField } from './NumericStepperField';

/** A held arrow must stop with the press, and one press must be one step. */
function Stepper({ start = 100, max = 300, disabled = false }: { start?: number; max?: number; disabled?: boolean }) {
  const [value, setValue] = useState(start);
  return (
    <NumericStepperField
      value={value}
      inputValue={String(value)}
      onInputChange={() => undefined}
      inputAriaLabel="Tempo"
      stepperAriaLabel="Tempo stepper"
      min={20}
      max={max}
      onBump={(delta) => {
        bumps += 1;
        setValue((v) => Math.min(max, v + delta));
      }}
      incrementAriaLabel="Up"
      decrementAriaLabel="Down"
      disabled={disabled}
      enableHoldToStep
    />
  );
}

let bumps = 0;
const up = () => screen.getByRole('button', { name: 'Up' });
const shown = () => Number(screen.getByRole<HTMLInputElement>('textbox', { name: 'Tempo' }).value);
/** In small steps, so React renders between two repeats as it does in a page. */
const wait = (ms: number) => {
  for (let left = ms; left > 0; left -= 10) act(() => void vi.advanceTimersByTime(Math.min(10, left)));
};
/** A real mouse sends pointer events first, and its click counts one press. */
const press = () => {
  fireEvent.pointerDown(up());
  fireEvent.mouseDown(up());
};
const release = (target: Element | Window) => {
  fireEvent.pointerUp(target);
  fireEvent.mouseUp(target);
};
const mouseClick = () => {
  press();
  release(up());
  fireEvent.click(up(), { detail: 1 });
};
/** Enter or Space: a click with no press behind it. */
const keyClick = () => fireEvent.click(up(), { detail: 0 });

describe('NumericStepperField arrows', () => {
  beforeEach(() => {
    bumps = 0;
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('steps once on press, then repeats after 260 ms, every 70 ms', () => {
    render(<Stepper />);
    press();
    expect(shown()).toBe(101);
    wait(259);
    expect(shown()).toBe(101);
    wait(1 + 70 * 3);
    expect(shown()).toBe(104);
    release(up());
    fireEvent.click(up(), { detail: 1 });
    wait(2000);
    expect(shown()).toBe(104);
  });

  it('steps once per click, by mouse and by keyboard', () => {
    render(<Stepper />);
    mouseClick();
    mouseClick();
    keyClick();
    mouseClick();
    expect(shown()).toBe(104);
  });

  it('still steps from the keyboard after a press that ends off the button', () => {
    render(<Stepper />);
    press();
    fireEvent.mouseLeave(up());
    release(document.body);
    keyClick();
    expect(shown()).toBe(102);
  });

  it.each([
    ['a release anywhere', () => release(window)],
    ['the pointer is cancelled', () => fireEvent.pointerCancel(window)],
    ['the window loses focus', () => fireEvent.blur(window)],
    ['the tab hides', () => fireEvent(document, new Event('visibilitychange'))],
    ['a right-click menu opens', () => fireEvent.contextMenu(up())],
  ])('stops on %s', (_name, end) => {
    render(<Stepper />);
    press();
    wait(400);
    act(() => void end());
    const at = shown();
    expect(at).toBeGreaterThan(101);
    wait(3000);
    expect(shown()).toBe(at);
  });

  it('ignores the right button', () => {
    render(<Stepper />);
    fireEvent.mouseDown(up(), { button: 2 });
    wait(1000);
    expect(shown()).toBe(100);
  });

  it('stops when the field is disabled, and does not start again when it comes back', () => {
    const { rerender } = render(<Stepper />);
    press();
    wait(400);
    rerender(<Stepper disabled />);
    const at = shown();
    wait(1000);
    rerender(<Stepper />);
    wait(1000);
    expect(shown()).toBe(at);
  });

  it('stops at the maximum', () => {
    render(<Stepper start={298} max={300} />);
    press();
    wait(3000);
    expect(shown()).toBe(300);
    expect(bumps).toBe(2);
  });
});
