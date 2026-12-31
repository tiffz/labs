import { useEffect, useRef, useState, type ReactNode } from 'react';
import BottomControlSvgIcon from '../icons/BottomControlSvgIcon';
import { EXPECTATIONS, RATINGS, type Review } from './script';
import { goalLabel } from './goals';
import type { Goal } from './types';
import { isTrying } from '../game/tries';

interface ReviewFormProps {
  review: Review;
  /** You have answered, and it is sliding away. */
  isLeaving: boolean;
  /** The last form: you fill in box 1 yourself, line by line. */
  isLast: boolean;
  /** What you could aim for next. */
  goals: Goal[];
  onGoal: (goal: Goal) => void;
  onDone: () => void;
  /** Box 1 was filled in before. */
  isFilled?: boolean;
  /** Puts the form away again, with nothing done. */
  onClose?: () => void;
  /** Takes the place of the buttons. */
  foot?: ReactNode;
}

/** The same form every time, and the cat steps on the same box. */
export default function ReviewForm({
  review: { title, report, rating, comment },
  isLast,
  goals,
  onGoal,
  onDone,
  isLeaving,
  isFilled = false,
  onClose,
  foot,
}: ReviewFormProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  /** Lines of box 1 you have written. */
  const [written, setWritten] = useState(isFilled ? EXPECTATIONS.length : 0);
  const hasFoot = foot !== undefined;
  useEffect(() => {
    if (!hasFoot) heading.current?.focus();
    // Only as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className={`story-panel review-sheet ${isLeaving ? 'leaving' : ''}`}
      inert={isLeaving}
    >
      <section className="review-form" aria-labelledby="review-title">
        <h2 id="review-title" ref={heading} tabIndex={-1}>
          {title}
        </h2>
        <dl>
          <dt>1. Expectations</dt>
          {isLast ? (
            <dd aria-live="polite">
              <ol className={`review-expectations${isTrying('ending') ? ' is-level' : ''}`}>
                {EXPECTATIONS.map((line, i) => (
                  <li key={line} className={i < written ? 'written' : ''} aria-hidden={i >= written}>
                    {line}
                  </li>
                ))}
              </ol>
            </dd>
          ) : (
            <dd className="blank">
              <span className="visually-hidden">Left blank</span>
            </dd>
          )}
          <dt>2. Your goal</dt>
          <dd>{report}</dd>
          <dt>3. Rating</dt>
          <dd>
            <ul>
              {RATINGS.map((option) => {
                const chosen = option === rating;
                return (
                  <li key={option} className={chosen ? 'chosen' : ''}>
                    <span className="review-box">
                      {chosen && (
                        <BottomControlSvgIcon name="pets" className="review-paw" />
                      )}
                    </span>
                    {option}
                    {chosen && (
                      <span className="visually-hidden"> (chosen)</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </dd>
          <dt>4. Comments</dt>
          <dd>{comment}</dd>
        </dl>
      </section>
      {foot ?? (!isLast ? (
        <div
          className="story-actions goals"
          role="group"
          aria-labelledby="review-work-on"
        >
          <p id="review-work-on">5. Your next goal</p>
          {goals.map((goal) => (
            <button
              key={goal.kind}
              type="button"
              className="story-action"
              // The tail of a fast run of clicks is not a choice.
              onClick={(event) => event.detail < 2 && onGoal(goal)}
            >
              {goalLabel(goal)}
              <small>
                +{goal.reward} {goal.reward === 1 ? 'merit' : 'merits'}
              </small>
            </button>
          ))}
        </div>
      ) : (
        <div className="story-actions">
          <button
            type="button"
            className="story-action primary"
            onClick={(event) => {
              if (event.detail > 1) return;
              if (written < EXPECTATIONS.length) setWritten(written + 1);
              else onDone();
            }}
          >
            {written === 0 ? 'Fill in line 1' : written < EXPECTATIONS.length ? 'And' : 'Sit down'}
          </button>
          {onClose && (
            <button type="button" className="story-action" onClick={onClose}>
              Close
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
