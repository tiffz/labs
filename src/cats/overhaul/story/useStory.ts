import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type { GameState } from '../game/types';
import { countPlay, noteCat, say, tellStory } from './progress';
import { AMBIENT, type AmbientId } from './script';

/** Small observations keep out of the way: this long after a story line, and after each other. */
const QUIET_AFTER_STORY_MS = 15_000;
const QUIET_AFTER_AMBIENT_MS = 45_000;

/** Tells the story as the game reaches it, and notices small things in between. */
export function useStory(
  game: GameState,
  update: Dispatch<SetStateAction<GameState>>,
  /** The ending has the floor. */
  isQuiet = false
) {
  useEffect(() => {
    if (isQuiet) return;
    if (tellStory(game) !== game) update(tellStory);
  }, [game, update, isQuiet]);

  const quietUntil = useRef(0);
  const { said } = game.story;
  useEffect(() => {
    quietUntil.current = Math.max(
      quietUntil.current,
      performance.now() + QUIET_AFTER_STORY_MS
    );
  }, [said]);

  // The opening belongs to the story alone.
  const started = game.story.told.includes('hired');
  const lastLine = useRef('');
  const notice = useCallback(
    (what: AmbientId) => {
      if (!started || isQuiet || performance.now() < quietUntil.current) return;
      quietUntil.current = performance.now() + QUIET_AFTER_AMBIENT_MS;
      const fresh = AMBIENT[what].filter((line) => line !== lastLine.current);
      const line = fresh[Math.floor(Math.random() * fresh.length)];
      lastLine.current = line;
      update((current) => say(current, [line]));
    },
    [started, isQuiet, update]
  );

  useEffect(() => {
    // It starts out asleep, and your first click wakes it.
    const note = (what: string) => started && update((current) => noteCat(current, what));
    const onUse = (event: Event) => note((event as CustomEvent<string>).detail);
    const onCaught = () => {
      note('feather');
      update(countPlay);
      notice('caught');
    };
    document.addEventListener('cat-uses', onUse);
    document.addEventListener('cat-pounce-complete', onCaught);
    return () => {
      document.removeEventListener('cat-uses', onUse);
      document.removeEventListener('cat-pounce-complete', onCaught);
    };
  }, [notice, started, update]);

  // You came back to a game you had started.
  const wasStarted = useRef(started);
  useEffect(() => {
    if (wasStarted.current)
      update((current) => noteCat(current, 'waited'));
  }, [update]);

  return notice;
}
