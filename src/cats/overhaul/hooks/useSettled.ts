import { useEffect, useState } from 'react';

/** Long enough for a run of quick clicks to stop. */
const SETTLE_MS = 700;

/**
 * False for a moment after `now` changes, so a click meant for what was there does not land on what came.
 * A new `stray` starts the wait again.
 */
export function useSettled(now: unknown, stray?: unknown): boolean {
  const [settled, setSettled] = useState(now);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(now), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [now, stray]);
  return settled === now;
}
