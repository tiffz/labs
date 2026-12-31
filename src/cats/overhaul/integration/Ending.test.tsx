// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { WorldContext } from '../context/WorldContextCore';
import { CatChoiceSystem, JumpImpulseSystem, MovementSystem, RunControlSystem, World } from '../engine';

// The switches are read as the game loads.
vi.hoisted(() => window.history.replaceState(null, '', '/cats/overhaul/?try=ending&from=last-form'));

const LINE = 'the cat is still here.';
const LAST = 'that was the last review.';
let now: number;
let reduced: boolean;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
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

const saved = () => JSON.parse(sessionStorage.getItem('cats:save:ending:last-form')!);
const pets = () => saved().story.pets as number;
/** As a hand does it: down, then the click. */
const pet = () => {
  fireEvent.pointerDown(screen.getByTestId('cat-body'));
  fireEvent.click(screen.getByTestId('cat-body'));
};
const press = (name: string) => fireEvent.click(screen.getByText(name, { selector: 'button' }));
// Looking for roles in the whole room takes a tenth of a second each time.
const seat = () => document.querySelector<HTMLElement>('.sitting-down');
const getUp = () => seat()!.querySelector('button');
const isAsleep = () => !document.querySelector('.eye-sleeping')!.classList.contains('hidden');
const sitDown = () => ['Fill in line 1', 'And', 'And', 'Sit down'].forEach(press);

/** The most it may take, and it may not be over before you have looked. */
const LONGEST = 20;

// Each plays up to 20 seconds of the game, frame by frame.
describe('the last beat of the ending (?try=ending)', { timeout: 20_000 }, () => {
  it('has the cat come, give one heart, say one line and sleep, with nothing for you to do', () => {
    open();
    const before = cat().z;
    sitDown();
    expect(seat()).toHaveFocus();
    expect(getUp()).toBeNull();
    // The form stays as you left it, with nothing on it to press.
    const form = document.querySelector('.review-sheet')!;
    expect(form).toHaveTextContent('sits down.');
    expect(form.querySelector('button')).toBeNull();
    step(1);
    expect(screen.queryByText(LINE)).toBeNull();
    let hearts = 0;
    let time = 1;
    for (; time < LONGEST && !isAsleep(); time += 0.1) {
      step(0.1);
      hearts = Math.max(hearts, document.querySelectorAll('.heart').length);
    }
    expect(time).toBeLessThan(LONGEST);
    expect(hearts).toBe(1);
    expect(cat().z).toBeGreaterThan(before);
    expect(screen.getByText(LINE)).toBeInTheDocument();
    expect(screen.queryByText('all of it, since day one.')).toBeNull();
    expect(document.querySelector('.review-sheet')).toBe(form);
  });

  it('takes no other touch, and "Get up" ends it', () => {
    open();
    sitDown();
    for (let i = 0; i < 18; i++) {
      step(1);
      fireEvent.click(seat()!);
      fireEvent.click(document.querySelector('.world-viewport')!);
      for (const key of ['w', 'Escape', 'ArrowLeft', 'Enter', ' ']) fireEvent.keyDown(document.body, { key });
      expect(seat(), `${i} seconds`).not.toBeNull();
    }
    // Moving the mouse is not a touch.
    fireEvent.mouseMove(document, { clientX: 5, clientY: 5 });
    step(1);
    expect(isAsleep()).toBe(true);
    expect(document.querySelector('.wand-click-area')).toBeNull();
    // It came to the keyboard, which was waiting for it.
    expect(getUp()).toHaveFocus();
    expect(getUp()).toHaveAccessibleName('Get up');
    fireEvent.click(getUp()!);
    // The second half of a double click finds nothing to buy.
    expect(document.querySelector('.story-panel')).toHaveAttribute('inert');
    step(0.5);
    expect(document.querySelector('.story-panel')).toHaveAttribute('inert');
    step(0.5);
    expect(document.querySelector('.story-panel')).not.toHaveAttribute('inert');
    expect(seat()).toBeNull();
    expect(isAsleep()).toBe(false);
    // Said once, and it goes by itself.
    expect(screen.getByText(LAST)).toBeInTheDocument();
    expect(screen.queryByText(LINE)).toBeNull();
    expect(document.querySelector('.game-layout')).not.toHaveClass('is-sitting');
    // The keyboard lands where it does after any other form.
    expect(document.querySelector('.story-panel')).toHaveFocus();
    // The cat stays, though you got up.
    const { x, z } = cat();
    step(15);
    expect(cat()).toMatchObject({ x, z });
    expect(screen.queryByText(LAST)).toBeNull();
  });

  it('offers "Get up" a few seconds after the line, petted or not', () => {
    open();
    sitDown();
    let line = 0;
    let button = 0;
    for (let time = 0; time < LONGEST && !button; time += 0.1) {
      step(0.1);
      if (!line && screen.queryByText(LINE)) line = time;
      if (line) pet();
      if (getUp()) button = time;
    }
    expect(line).toBeGreaterThan(0);
    expect(button - line).toBeGreaterThan(2);
    expect(button - line).toBeLessThan(4);
  });

  it('lets you pet the cat once it has come, and it stays up while you do', () => {
    open();
    sitDown();
    const before = pets();
    // It is on its way, so the room is not listening yet.
    step(1);
    expect(document.querySelector('.world-viewport-container')).toHaveAttribute('inert');
    step(6);
    expect(document.querySelector('.world-viewport-container')).not.toHaveAttribute('inert');
    for (let i = 0; i < 6; i++) {
      pet();
      step(0.2);
      expect(document.querySelectorAll('.heart:not(.is-slow)').length).toBeGreaterThan(0);
      step(1.6);
      expect(isAsleep(), `pet ${i}`).toBe(false);
    }
    expect(pets()).toBe(before + 6);
    expect(screen.getByText(LINE)).toBeInTheDocument();
  });

  it('wakes for a pet, counts it, and nods off again', () => {
    open();
    sitDown();
    step(17);
    expect(isAsleep()).toBe(true);
    const before = pets();
    pet();
    expect(isAsleep()).toBe(false);
    expect(pets()).toBe(before + 1);
    expect(seat()).not.toBeNull();
    step(8);
    expect(isAsleep()).toBe(true);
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

  it('plays again from the finished form, also after a reload, and counts nothing twice', () => {
    open();
    sitDown();
    step(13);
    fireEvent.click(getUp()!);
    step(1);
    open();
    const counts = () => {
      const { story, earnedAwards, earnedMerits, specialActions } = saved();
      return { story, earnedAwards, earnedMerits, specialActions };
    };
    const before = counts();
    press('Meets expectations');
    expect(document.querySelector('.review-sheet')).toHaveTextContent('sits down.');
    press('Close');
    step(1);
    expect(document.querySelector('.review-sheet')).toBeNull();
    press('Meets expectations');
    press('Sit down');
    expect(seat()).toHaveFocus();
    step(9);
    expect(screen.getByText(LINE)).toBeInTheDocument();
    step(4);
    fireEvent.click(getUp()!);
    step(1);
    expect(screen.queryByText(LINE)).toBeNull();
    expect(screen.queryByText(LAST)).toBeNull();
    expect(counts()).toEqual(before);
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
    fireEvent.click(getUp()!);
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
