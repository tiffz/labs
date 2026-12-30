// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { WorldContext } from '../context/WorldContextCore';
import { CatChoiceSystem, JumpImpulseSystem, MovementSystem, RunControlSystem, World } from '../engine';

// The switches are read as the game loads.
vi.hoisted(() => window.history.replaceState(null, '', '/cats/overhaul/?try=ending&from=last-form'));

const LINE = 'the cat is still here.';
let now: number;
let reduced: boolean;

beforeEach(() => {
  localStorage.clear();
  reduced = false;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  now = 1e6;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('reduce'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  // The frames are the test's own, so that a hidden tab can have none.
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const portal = document.createElement('div');
  portal.id = 'heart-container';
  document.body.appendChild(portal);
});
afterEach(() => {
  cleanup();
  document.getElementById('heart-container')?.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

let world: World;
/** Opens the game, as a reload does. */
function open() {
  cleanup();
  world = new World();
  render(<WorldContext.Provider value={world}><App /></WorldContext.Provider>);
}
const cat = () => world.transforms.get([...world.cats.entries()][0][0])!;

function step(seconds: number) {
  // Five steps of the world to a drawn frame, or this takes a minute.
  for (let frame = 0; frame < Math.round(seconds * 10); frame++)
    act(() => {
      now += 100;
      for (let i = 0; i < 5; i++)
        for (const system of [CatChoiceSystem, RunControlSystem, JumpImpulseSystem, MovementSystem]) system(world, 20);
      window.dispatchEvent(new CustomEvent('world-tick'));
      vi.advanceTimersByTime(100);
    });
}

const press = (name: string) => fireEvent.click(screen.getByText(name, { selector: 'button' }));
// Looking for roles in the whole room takes a tenth of a second each time.
const seat = () => document.querySelector<HTMLElement>('.sitting-down');
const isAsleep = () => !document.querySelector('.eye-sleeping')!.classList.contains('hidden');
const sitDown = () => ['Fill in line 1', 'And', 'And', 'Sit down'].forEach(press);

/** The most it may take, and it may not be over before you have looked. */
const LONGEST = 20;

describe('the last beat of the ending (?try=ending)', () => {
  it('has the cat come, give one heart, say one line and sleep, with nothing for you to do', () => {
    open();
    const before = cat().z;
    sitDown();
    expect(seat()).toHaveFocus();
    expect(seat()).toHaveAccessibleName('Get up');
    step(1);
    expect(screen.queryByText(LINE)).toBeNull();
    let hearts = 0;
    let time = 1;
    for (; time < LONGEST && !isAsleep(); time += 0.1) {
      step(0.1);
      hearts = Math.max(hearts, document.querySelectorAll('.heart').length);
      // A blink is not sleep.
      if (seat()?.getAttribute('aria-disabled') === 'false') break;
    }
    expect(time).toBeLessThan(LONGEST);
    expect(hearts).toBe(1);
    expect(cat().z).toBeGreaterThan(before);
    expect(screen.getByText(LINE)).toBeInTheDocument();
    expect(screen.queryByText('all of it, since day one.')).toBeNull();
    expect(document.querySelector('.review-done')).toHaveTextContent('Meets expectations');
  });

  it('takes no press, key or stray mouse until the cat sleeps, and then any touch ends it', () => {
    open();
    sitDown();
    for (let i = 0; i < 12; i++) {
      step(1);
      fireEvent.click(seat()!);
      fireEvent.keyDown(document.body, { key: 'w' });
      fireEvent.keyDown(document.body, { key: 'Enter' });
      expect(seat(), `${i} seconds`).not.toBeNull();
    }
    step(6);
    // Moving the mouse is not a touch.
    fireEvent.mouseMove(document, { clientX: 5, clientY: 5 });
    step(1);
    expect(isAsleep()).toBe(true);
    expect(document.querySelector('.wand-click-area')).toBeNull();
    fireEvent.click(seat()!);
    expect(seat()).toBeNull();
    expect(isAsleep()).toBe(false);
    expect(document.querySelector('.game-layout')).not.toHaveClass('is-sitting');
    // The keyboard lands where it does after any other form.
    expect(document.querySelector('.story-panel')).toHaveFocus();
    fireEvent.click(screen.getByTestId('cat-body'));
    step(0.2);
    expect(document.querySelectorAll('.heart').length).toBeGreaterThan(0);
    // "the cat is still here.", so it had better be.
    const { x, z } = cat();
    step(15);
    expect(cat()).toMatchObject({ x, z });
  });

  it.each(['Enter', ' ', 'Escape'])('ends on the key "%s"', (key) => {
    open();
    sitDown();
    step(18);
    fireEvent.keyDown(document.activeElement!, { key });
    expect(seat()).toBeNull();
  });

  it('starts again after a reload halfway, and not once the cat has stayed', () => {
    open();
    sitDown();
    step(3);
    open();
    expect(seat()).not.toBeNull();
    step(9);
    expect(screen.getByText(LINE)).toBeInTheDocument();
    open();
    expect(seat()).toBeNull();
  });

  it('waits while the tab is hidden', () => {
    open();
    sitDown();
    step(2);
    // A hidden tab has timers but no frames.
    act(() => {
      now += 600_000;
      vi.advanceTimersByTime(600_000);
    });
    step(1);
    expect(screen.queryByText(LINE)).toBeNull();
    expect(isAsleep()).toBe(false);
    step(8);
    expect(screen.getByText(LINE)).toBeInTheDocument();
  });

  it('puts the feather down', () => {
    open();
    fireEvent.keyDown(document.body, { key: 'w' });
    expect(document.querySelector('.wand-click-area')).not.toBeNull();
    sitDown();
    expect(document.querySelector('.wand-click-area')).toBeNull();
    step(18);
    fireEvent.click(seat()!);
    expect(document.querySelector('.wand-click-area')).toBeNull();
  });

  it('has the cat simply there when you asked for less motion', () => {
    reduced = true;
    open();
    sitDown();
    const places = new Set<number>();
    for (let i = 0; i < 180; i++) {
      step(0.1);
      places.add(Math.round(cat().z));
    }
    expect(places.size).toBeLessThanOrEqual(2);
    expect(isAsleep()).toBe(true);
    expect(screen.getByText(LINE)).toBeInTheDocument();
  });
});
