import { useEffect, useRef, useState } from 'react';
import { isPromotionLine } from './script';

/** Time to read a line before the next one. */
const READ_MS = 2400;
/** Then it fades, and the room is quiet again. */
const LINGER_MS = 6000;
/** Lines that may wait their turn. Older ones are dropped, so words never trail the game. */
const MAX_WAITING = 1;

interface StoryCaptionProps {
  lines: string[];
  /** Lines ever told. A line's place in this count never changes. */
  said: number;
  /** A form is open, so lines wait. */
  isPaused: boolean;
  /** The last line of the story stays until you get up, and goes when you do. */
  isHeld?: boolean;
  /** You sat down again. This line shows without being told twice. */
  again?: string;
}

/** One line at a time, under the counters, where you are already looking. */
export default function StoryCaption({
  lines,
  said,
  isPaused,
  isHeld = false,
  again,
}: StoryCaptionProps) {
  const [shown, setShown] = useState(said);
  const [isVisible, setIsVisible] = useState(false);
  const lastAt = useRef(-Infinity);

  useEffect(() => {
    if (isPaused || shown >= said) return;
    /** The newest promotion goes before every other line, or a quick run of them would hide most. */
    const at = lines.map((line, i) => said - (lines.length - 1 - i) > shown && isPromotionLine(line)).lastIndexOf(true);
    const promotion = at < 0 ? 0 : said - (lines.length - 1 - at);
    const wait = promotion ? 0 : Math.max(0, lastAt.current + READ_MS - performance.now());
    const timer = setTimeout(() => {
      lastAt.current = performance.now();
      setShown((count) => promotion || Math.max(count + 1, said - MAX_WAITING));
      setIsVisible(true);
    }, wait);
    return () => clearTimeout(timer);
  }, [isPaused, lines, shown, said]);

  useEffect(() => {
    if (!isVisible || isHeld) return;
    const timer = setTimeout(() => setIsVisible(false), LINGER_MS);
    return () => clearTimeout(timer);
  }, [isVisible, isHeld, shown]);

  useEffect(() => {
    if (isHeld) return () => setIsVisible(false);
  }, [isHeld]);

  const line = again ?? (isVisible ? lines[lines.length - 1 - (said - shown)] : undefined);
  return (
    <div className="story-caption" role="status">
      {line && <p key={shown}>{line}</p>}
    </div>
  );
}
