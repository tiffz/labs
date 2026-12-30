// @vitest-environment jsdom
import { render, screen, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import App from '../App';
import { newGame } from '../game/newGame';
import { saveGame } from '../game/save';
import { AMBIENT } from '../story/script';

describe('App Pounce Event Log', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('shows atmospheric pounce-complete text in the story log', async () => {
    // Create portal root expected by App
    const portalContainer = document.createElement('div');
    portalContainer.id = 'heart-container';
    document.body.appendChild(portalContainer);

    // Small observations start after the opening, and keep clear of story lines.
    const game = newGame();
    saveGame({ ...game, catHas: ['waited', 'feather'], story: { ...game.story, pets: 100, told: ['cat', 'allowed', 'purr', 'lean', 'hired', 'waited', 'feather'] } });
    render(<App />);
    const later = performance.now() + 60_000;
    vi.spyOn(performance, 'now').mockReturnValue(later);
    // Dispatch the global event that animation controller would fire
    act(() => {
      document.dispatchEvent(new Event('cat-pounce-complete'));
    });
    const msg = await screen.findByText((text) => AMBIENT.caught.some((line) => line === text));
    expect(msg).toBeTruthy();
  });
});

