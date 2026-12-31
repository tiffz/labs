import { useEffect, useRef, useState } from 'react';
import { onFrames } from './useEnding';

/** Time to read the last line before there is a button to look at. */
const READ_MS = 3000;

interface SittingDownProps {
  /** The last line is up. */
  isSaid: boolean;
  onGetUp: () => void;
}

/** The foot of the last form while you sit. After the last line it holds the one way back. */
export default function SittingDown({ isSaid, onGetUp }: SittingDownProps) {
  const seat = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [canGetUp, setCanGetUp] = useState(false);
  useEffect(() => seat.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    if (!isSaid) return;
    let spent = 0;
    return onFrames((ms) => (spent += ms) >= READ_MS && setCanGetUp(true));
  }, [isSaid]);

  // The keyboard moves on to it, unless it is busy with the cat.
  useEffect(() => {
    if (canGetUp && document.activeElement === seat.current) button.current?.focus({ preventScroll: true });
  }, [canGetUp]);

  // The room listens for keys everywhere: W for the feather, the arrows to look round.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (['Tab', 'Enter', ' '].includes(event.key) || event.metaKey || event.ctrlKey || event.altKey) return;
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <div ref={seat} className="story-actions sitting-down" role="group" aria-label="Game" tabIndex={-1}>
      {canGetUp && (
        <button ref={button} type="button" className="story-action" onClick={onGetUp}>
          Get up
        </button>
      )}
    </div>
  );
}
