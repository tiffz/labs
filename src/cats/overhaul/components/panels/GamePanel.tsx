import React, { useEffect, useRef, useState } from 'react';
import JobPanel from './JobPanel';
import MeritsPanel from './MeritsPanel';
import ThingsPanel from './ThingsPanel';
import type { Milestone, Award } from '../../data/achievementData';
import { getAvailableMeritPoints } from '../../data/meritUpgradeData';
import type { GameState } from '../../game/types';
import MaterialIcon from '../../icons/MaterialIcon';
import { GameEconomyService, type EconomyCalculations } from '../../services/GameEconomyService';
import { goalChoices } from '../../story/goals';
import ReviewForm from '../../story/ReviewForm';
import ReviewGoal from '../../story/ReviewGoal';
import {
  askCat,
  chooseGoal,
  finish,
  isRevealed,
  openReview,
  takeLastGoal,
} from '../../story/progress';
import type { Review } from '../../story/script';
import type { Goal } from '../../story/types';
import '../../story/story.css';

interface GamePanelProps {
  game: GameState;
  economy: EconomyCalculations;
  updateGame: React.Dispatch<React.SetStateAction<GameState>>;
  onPromote: (jobId: string) => void;
  onInterview: (jobId: string) => void;
  onPurchaseThing: (thingId: string) => void;
  onPurchaseUpgrade: (upgradeId: string) => void;
  onStartOver: () => void;
  earnedMerits: Milestone[];
  availableMerits: Milestone[];
  earnedAwards: Award[];
  availableAwards: Award[];
}

interface Form {
  key: string;
  review: Review;
  isLast: boolean;
  goals: Goal[];
}

/** Matches `story-sheet-out` in story.css. */
const FORM_EXIT_MS = 220;

/**
 * One column, read top to bottom: what you do, what it buys, what the cat makes of it. Each part
 * has its place before it arrives. Forms and merits lie on top.
 */
const GamePanel: React.FC<GamePanelProps> = ({
  game,
  economy,
  updateGame,
  onPromote,
  onInterview,
  onPurchaseThing,
  onPurchaseUpgrade,
  onStartOver,
  earnedMerits,
  availableMerits,
  earnedAwards,
  availableAwards,
}) => {
  const review = openReview(game);
  const form: Form | null = review && {
    // A fresh form each time, so the paw lands again.
    key: `${game.story.open}-${game.story.reviews}`,
    review,
    isLast: game.story.open === 'ending',
    goals: goalChoices(game),
  };
  /** The form you just put away, while it slides off. */
  const [leaving, setLeaving] = useState<Form | null>(null);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(null), FORM_EXIT_MS);
    return () => clearTimeout(timer);
  }, [leaving]);
  const sheet = form ?? leaving;

  const [showMerits, setShowMerits] = useState(false);
  const isCovered = form !== null || showMerits;
  const panel = useRef<HTMLDivElement>(null);
  const wasCovered = useRef(false);
  useEffect(() => {
    // The keyboard lands back here when a sheet closes
    if (wasCovered.current && !isCovered)
      panel.current?.focus({ preventScroll: true });
    wasCovered.current = isCovered;
  }, [isCovered]);

  const points = getAvailableMeritPoints(game.earnedMerits, game.spentMerits, game.story.merits);

  return (
    <div className="story-desk">
      <div
        ref={panel}
        className="story-panel"
        tabIndex={-1}
        inert={isCovered}
        role="group"
        aria-label="Game"
      >
        {isRevealed.merits(game) && (
          <button
            type="button"
            className="merits-button"
            aria-label={`Merits, ${points} to spend`}
            onClick={() => setShowMerits(true)}
          >
            <MaterialIcon icon="kid_star" />
            Merits
            <span key={points} className="merits-count">
              {points}
            </span>
          </button>
        )}
        <JobPanel
          game={game}
          payBoost={economy.boosts.pay}
          onPromote={onPromote}
          onInterview={onInterview}
        />
        <div className="things-scroll">
          {isRevealed.things(game) && (
            <ThingsPanel
              thingQuantities={game.thingQuantities}
              onPurchaseThing={onPurchaseThing}
              currentTreats={game.treats}
              economy={economy}
              loveFrom={(id) => GameEconomyService.loveFromOneMore(game, id)}
            />
          )}
        </div>
        {game.story.finished ? (
          <p className="review-goal review-done">Meets expectations</p>
        ) : isRevealed.goal(game) && (
          <ReviewGoal
            game={game}
            onAsk={() => updateGame(askCat)}
            onTakeLast={() => updateGame(takeLastGoal)}
          />
        )}
      </div>
      {showMerits && !form && (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape closes a dialog
        <div
          className="story-panel review-sheet"
          role="dialog"
          aria-label="Merits"
          onKeyDown={(event) => event.key === 'Escape' && setShowMerits(false)}
        >
          <div className="merits-sheet-header">
            <h2>Merits</h2>
            <button
              type="button"
              className="story-action"
              // eslint-disable-next-line jsx-a11y/no-autofocus -- the sheet just opened over what had focus
              autoFocus
              onClick={() => setShowMerits(false)}
            >
              Close
            </button>
          </div>
          <div className="things-scroll">
            <MeritsPanel
              earnedMerits={earnedMerits}
              availableMerits={availableMerits}
              earnedAwards={earnedAwards}
              availableAwards={availableAwards}
              spentMerits={game.spentMerits}
              meritsFromGoals={game.story.merits}
              onPurchaseUpgrade={onPurchaseUpgrade}
              currentLove={game.love}
              currentTreats={game.treats}
              currentJobLevels={game.jobLevels}
              currentThingQuantities={game.thingQuantities}
              specialActions={game.specialActions}
            />
            <button
              type="button"
              className="start-over"
              onClick={() => {
                if (window.confirm('Start over? This erases your save.'))
                  onStartOver();
              }}
            >
              Start over
            </button>
          </div>
        </div>
      )}
      {sheet && (
        <ReviewForm
          key={sheet.key}
          review={sheet.review}
          isLeaving={!form}
          isLast={sheet.isLast}
          goals={sheet.goals}
          onGoal={(goal) => {
            setLeaving(form);
            updateGame((current) => chooseGoal(current, goal));
          }}
          onDone={() => {
            setLeaving(form);
            updateGame(finish);
          }}
        />
      )}
    </div>
  );
};

export default GamePanel;
