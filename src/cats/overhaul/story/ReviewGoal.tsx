import type { GameState } from '../game/types';
import MaterialIcon from '../icons/MaterialIcon';
import { formatAmount } from '../utils/formatAmount';
import { goalLabel, goalProgress, goalUnit } from './goals';

/** The goal you set yourself, always in sight. Reached, it turns into the next review. */
export default function ReviewGoal({ game, onAsk }: { game: GameState; onAsk: () => void }) {
  const { goal } = game.story;
  const progress = goalProgress(game);
  const label = goalLabel(goal);
  const { reward } = goal;

  return (
    <div className="review-goal">
      <div className="review-goal-text">
        <span className="review-goal-label">{label}</span>
        <span className="review-goal-reward">
          {goal.done ? '+' : ''}
          {reward}
          <MaterialIcon icon="kid_star" />
          <span className="visually-hidden">{reward === 1 ? 'merit' : 'merits'}</span>
        </span>
      </div>
      {goal.done ? (
        <button type="button" className="story-action primary" onClick={onAsk}>
          Ask the cat for a review
        </button>
      ) : (
        <div className="review-goal-row">
          <div
            className="review-goal-bar"
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={goal.count}
            aria-valuenow={Math.floor(progress)}
          >
            <span style={{ width: `${(100 * progress) / goal.count}%` }} />
          </div>
          <span>
            {formatAmount(progress)} / {formatAmount(goal.count)} {goalUnit(goal)}
          </span>
        </div>
      )}
    </div>
  );
}
