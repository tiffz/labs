import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { newGame } from './newGame';
import { SAVE_KEY, loadGame, saveGame } from './save';
import type { GameState } from './types';

/**
 * Saves every change. Two open tabs would erase each other's progress, so when another tab saves,
 * this one waits, and picks up that save when you come back to it.
 */
export function useSavedGame(
  game: GameState,
  update: Dispatch<SetStateAction<GameState>>
) {
  const waiting = useRef(false);
  const startingOver = useRef(false);

  useEffect(() => {
    if (!waiting.current && !startingOver.current) saveGame(game);
  }, [game]);

  useEffect(() => {
    const onOtherTab = ({ key }: StorageEvent) => {
      if (key === SAVE_KEY && !document.hasFocus()) waiting.current = true;
    };
    const onReturn = () => {
      if (!waiting.current) return;
      waiting.current = false;
      const saved = loadGame();
      if (saved) update(saved);
    };
    window.addEventListener('storage', onOtherTab);
    window.addEventListener('focus', onReturn);
    window.addEventListener('pointerdown', onReturn, true);
    return () => {
      window.removeEventListener('storage', onOtherTab);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('pointerdown', onReturn, true);
    };
  }, [update]);

  const isWaiting = useCallback(() => waiting.current, []);

  /** Income can land while the page reloads, and must not save the old game back. */
  const startOver = useCallback(() => {
    startingOver.current = true;
    saveGame(newGame());
    window.location.reload();
  }, []);

  return { isWaiting, startOver };
}
