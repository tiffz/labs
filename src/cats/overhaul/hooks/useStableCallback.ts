import { useRef, useCallback, useInsertionEffect } from 'react';

/**
 * Creates a stable callback that doesn't change between renders.
 * This prevents infinite loops in useEffect dependencies.
 *
 * Do not call it while rendering: it runs the callback from the last finished render.
 */
export function useStableCallback<T extends (...args: never[]) => unknown>(callback: T): T {
  const callbackRef = useRef(callback);

  // Runs before every layout effect and effect, so all of them see the latest callback.
  useInsertionEffect(() => {
    callbackRef.current = callback;
  });

  return useCallback((...args: Parameters<T>) => {
    return callbackRef.current(...args);
  }, []) as T;
}
