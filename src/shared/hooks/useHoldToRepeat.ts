import { useCallback, useEffect, useRef } from 'react';

/**
 * Repeat an action while a button is held.
 *
 * THE REPEAT MUST NOT OUTLIVE THE GESTURE THAT STARTED IT. The button alone cannot promise that: a
 * browser that takes the gesture over sends `pointercancel`, not `pointerup`, and a page that loses
 * focus may hear nothing at all. Count's tempo once climbed from 120 to 177 in eight seconds with
 * nobody touching it. So while a repeat is live, a release or cancel anywhere, a blurred window, a
 * tab switch or `disabled` ends it.
 */
export function useHoldToRepeat(
  action: () => void,
  { delayMs, intervalMs, disabled = false }: { delayMs: number; intervalMs: number; disabled?: boolean },
): { start: (press: { pointerType?: string }) => void; stop: () => void } {
  const actionRef = useRef(action);
  useEffect(() => {
    actionRef.current = action;
  }, [action]);

  /** Ends the running repeat, its timers and its listeners. */
  const endRef = useRef<(() => void) | null>(null);
  const stop = useCallback(() => {
    endRef.current?.();
    endRef.current = null;
  }, []);

  const start = useCallback((press: { pointerType?: string }) => {
    stop();
    const listeners = new AbortController();
    const until = { signal: listeners.signal };
    for (const type of ['pointerup', 'pointercancel', 'mouseup', 'blur']) window.addEventListener(type, stop, until);
    document.addEventListener('visibilitychange', stop, until);
    // A menu swallows a mouse's release. A long touch sends the same event while still held.
    if (press.pointerType !== 'touch') window.addEventListener('contextmenu', stop, until);
    let interval: number | undefined;
    const delay = window.setTimeout(() => {
      interval = window.setInterval(() => actionRef.current(), intervalMs);
    }, delayMs);
    endRef.current = () => {
      window.clearTimeout(delay);
      window.clearInterval(interval);
      listeners.abort();
    };
  }, [delayMs, intervalMs, stop]);

  // On unmount, and when the control is disabled mid-press.
  useEffect(() => stop, [disabled, stop]);

  return { start, stop };
}
