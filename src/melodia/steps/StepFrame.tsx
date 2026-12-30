import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { RunState } from '../useTuneRun';

/** Longer than the gap in a double tap, shorter than anyone needs to read a new button. */
const SETTLE_MS = 350;

export interface StepFrameProps {
  title: string;
  /** Changes whenever the buttons do. */
  stage: string;
  /** What to do, in a sentence or 2. While the tune runs, the count takes its place. */
  children: ReactNode;
  actions: ReactNode;
}

/**
 * The words and buttons under the staff. New buttons land under the finger that tapped the old ones,
 * so they wait a moment before they work. Otherwise a double tap on Next could open the mic.
 */
export default function StepFrame({ title, stage, children, actions }: StepFrameProps): ReactElement {
  const heading = useRef<HTMLHeadingElement>(null);
  const [settledStage, setSettledStage] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSettledStage(stage);
      // The tapped button is gone and took the focus with it. Put it where the news is, but leave a
      // page that has just opened alone. Any sooner, and the second half of a double tap moves it.
      if (document.activeElement === document.body && navigator.userActivation?.hasBeenActive) {
        heading.current?.focus({ preventScroll: true });
      }
    }, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [stage]);

  return (
    <section className="melodia-step" aria-labelledby="melodia-step-title">
      <h2 id="melodia-step-title" ref={heading} tabIndex={-1}>
        {title}
      </h2>
      <div className="melodia-step-body">{children}</div>
      <div className="melodia-actions" inert={settledStage !== stage}>
        {actions}
      </div>
    </section>
  );
}

/** "3" while counting in, then what to do. */
export function RunStatus({ state, beatsPerBar, now }: { state: RunState; beatsPerBar: number; now: string }): ReactElement {
  if (state.status === 'blocked') {
    return <p role="alert">Your browser blocked the sound. Tap the button again.</p>;
  }
  if (state.status !== 'running') return <p>Getting ready…</p>;
  if (state.beat >= 0) return <p className="melodia-now">{now}</p>;
  return (
    <p className="melodia-count" aria-label="Counting in">
      {Math.max(1, beatsPerBar + Math.floor(state.beat) + 1)}
    </p>
  );
}
