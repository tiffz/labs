import { useEffect, useRef } from 'react';

interface SittingDownProps {
  /** The cat is asleep, so a touch may end it. */
  canGetUp: boolean;
  onGetUp: () => void;
}

/**
 * You are sitting down. This lies over the whole screen, unseen, so nothing under it can be pressed and
 * the touch that ends it presses nothing either. The keyboard waits here too.
 */
export default function SittingDown({ canGetUp, onGetUp }: SittingDownProps) {
  const seat = useRef<HTMLButtonElement>(null);
  useEffect(() => seat.current?.focus({ preventScroll: true }), []);

  // The room listens for keys everywhere: W for the feather, the arrows to look round.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Tab' || event.metaKey || event.ctrlKey || event.altKey) return;
      event.stopPropagation();
      if (!['Enter', ' ', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      if (canGetUp && !event.repeat) onGetUp();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [canGetUp, onGetUp]);

  return (
    <button
      ref={seat}
      type="button"
      className="sitting-down"
      aria-label="Get up"
      aria-disabled={!canGetUp}
      onClick={() => canGetUp && onGetUp()}
    />
  );
}
