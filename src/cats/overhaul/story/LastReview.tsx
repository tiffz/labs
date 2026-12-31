import { useEffect, useState } from 'react';
import { LAST_REVIEW } from './script';

/** Time to look round the shop, and still find it there. */
const LINGER_MS = 9000;

/** Said once, when you get up: the reviews are over and the game is not. It lies over the foot of the panel. */
export default function LastReview({ isUp }: { isUp: boolean }) {
  const [isOver, setIsOver] = useState(false);
  useEffect(() => {
    if (!isUp) return;
    const timer = setTimeout(() => setIsOver(true), LINGER_MS);
    return () => clearTimeout(timer);
  }, [isUp]);

  return (
    <div role="status">
      {isUp && !isOver && (
        <p className="last-review">
          {LAST_REVIEW.map((line) => (
            <span key={line}>{line} </span>
          ))}
        </p>
      )}
    </div>
  );
}
