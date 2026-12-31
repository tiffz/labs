import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { isAtFront, type World } from '../engine';
import type { GameState } from '../game/types';
import { isTrying } from '../game/tries';
import { catStayed, isSittingDown } from './progress';

/**
 * The last beat. `sit`: the counters fade. `come`: the cat walks to the front of the rug. `look`: it
 * tilts its head. `heart`: one heart rises. `line`: the last words. `drowsy`: it nods. `sleep`: until you get up.
 * `petted`: you woke it, or kept it up. It nods off again once you stop.
 */
export type EndingStep = 'sit' | 'come' | 'look' | 'heart' | 'line' | 'petted' | 'drowsy' | 'sleep';

/** Longest frame that counts. A hidden tab gets no frames, so the cat waits for you to look. */
const LONGEST_FRAME_MS = 100;
const SIT_MS = 1600;
/** It sits a moment before it does anything. Unless something is badly wrong, it is there by then. */
const SETTLE_MS = 900;
const LOST_MS = 9000;
const LOOK_MS = 1700;
const HEART_MS = 900;
const LINE_MS = 2600;
/** Long enough for one slow blink (`Cat.tsx`). */
const DROWSY_MS = 4800;
const PETTED_MS = 1000;

/** Calls back with the time each drawn frame took. */
export function onFrames(callback: (ms: number) => void): () => void {
  let last = performance.now();
  const onTick = () => {
    const now = performance.now();
    callback(Math.min(now - last, LONGEST_FRAME_MS));
    last = now;
  };
  window.addEventListener('world-tick', onTick);
  return () => window.removeEventListener('world-tick', onTick);
}

interface Ending {
  game: GameState;
  update: Dispatch<SetStateAction<GameState>>;
  world: World;
  /** One heart rises from the cat. */
  onHeart: () => void;
}

/** What happens once you sit down (`?try=ending`). Null the rest of the time, and always without the address. */
export function useEnding({ game, update, world, onHeart }: Ending) {
  const [step, setStep] = useState<EndingStep | null>(null);
  /** You are looking at the last form again. None of this is saved, so nothing counts twice. */
  const [isReading, setIsReading] = useState(false);
  const [isAgain, setIsAgain] = useState(false);
  const isDue = isTrying('ending') && isSittingDown(game);
  // Another tab may bring back a game that has not ended.
  const next = step === null ? (isDue ? 'sit' : null) : game.story.finished ? step : null;
  if (next !== step) setStep(next);

  /** Time spent in this step. */
  const spentMs = useRef(0);
  useEffect(() => {
    if (step === null || step === 'sleep') return;
    spentMs.current = 0;
    let settled = 0;
    return onFrames((frame) => {
      const spent = (spentMs.current += frame);
      if (step === 'sit' && spent >= SIT_MS) setStep('come');
      if (step === 'come') {
        settled = isAtFront(world) ? settled + frame : 0;
        if (settled >= SETTLE_MS || spent >= LOST_MS) setStep('look');
      }
      if (step === 'look' && spent >= LOOK_MS) setStep('heart');
      if (step === 'heart' && spent >= HEART_MS) setStep('line');
      if (step === 'line' && spent >= LINE_MS) setStep('drowsy');
      if (step === 'petted' && spent >= PETTED_MS) setStep('drowsy');
      if (step === 'drowsy' && spent >= DROWSY_MS) setStep('sleep');
    });
  }, [step, world]);

  useEffect(() => {
    if (step === 'heart') onHeart();
    if (step === 'line') update(catStayed);
  }, [step, onHeart, update]);

  // On the way down, so the cat is awake by the time the click lands, and answers it.
  const canWake = step === 'line' || step === 'petted' || step === 'drowsy' || step === 'sleep';
  useEffect(() => {
    if (!canWake) return;
    const onTouch = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return;
      if (!(event.target instanceof Element && event.target.closest('.cat-pettable'))) return;
      spentMs.current = 0;
      setStep('petted');
    };
    window.addEventListener('pointerdown', onTouch, true);
    window.addEventListener('keydown', onTouch, true);
    return () => {
      window.removeEventListener('pointerdown', onTouch, true);
      window.removeEventListener('keydown', onTouch, true);
    };
  }, [canWake]);

  const getUp = useCallback(() => setStep(null), []);
  const readAgain = useCallback(() => setIsReading(true), []);
  const putAway = useCallback(() => setIsReading(false), []);
  const sitAgain = useCallback(() => {
    setIsReading(false);
    setIsAgain(true);
    setStep('sit');
  }, []);
  return { step, getUp, isReading, isAgain, readAgain, putAway, sitAgain };
}
