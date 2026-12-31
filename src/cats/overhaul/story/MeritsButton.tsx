import { getAvailableMeritPoints } from '../data/meritUpgradeData';
import type { GameState } from '../game/types';
import MaterialIcon from '../icons/MaterialIcon';
import { isRevealed } from './progress';

/** Sits beside the counters, in room that is free from the start, so nothing moves when it first shows. */
export default function MeritsButton({
  game,
  isCovered,
  onClick,
}: {
  game: GameState;
  /** A sheet covers the panel it opens in. */
  isCovered: boolean;
  onClick: () => void;
}) {
  if (!isRevealed.merits(game)) return null;
  const points = getAvailableMeritPoints(game.earnedMerits, game.spentMerits, game.story.merits);
  return (
    <button
      type="button"
      className="merits-button"
      aria-label={`Merits, ${points} to spend`}
      inert={isCovered}
      onClick={onClick}
    >
      <MaterialIcon icon="kid_star" />
      <span className="merits-word">Merits</span>
      <span key={points} className="merits-count">
        {points}
      </span>
    </button>
  );
}
