import React, { useEffect, useRef, useState } from 'react';
import JobPanel from './JobPanel';
import MeritsPanel from './MeritsPanel';
import ThingsPanel from './ThingsPanel';
import type { Milestone, Award } from '../../data/achievementData';
import { getAvailableMeritPoints } from '../../data/meritUpgradeData';
import type { GameState } from '../../game/types';
import MaterialIcon from '../../icons/MaterialIcon';
import type { EconomyCalculations } from '../../services/GameEconomyService';
import { goalChoices } from '../../story/goals';
import ReviewForm from '../../story/ReviewForm';
import ReviewGoal from '../../story/ReviewGoal';
import {
  askCat,
  chooseGoal,
  finish,
  isRevealed,
  openReview,
} from '../../story/progress';
import LastReview from '../../story/LastReview';
import SittingDown from '../../story/SittingDown';
import { useSettled } from '../../hooks/useSettled';
import { catReview, type Review } from '../../story/script';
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
  /** What the last form does once it is filled in (`?try=ending`). */
  ending?: {
    /** You sat down. The form stays, with nothing on it to press until the last line is up. */
    isSitting: boolean;
    isSaid: boolean;
    onGetUp: () => void;
    /** You opened it again. */
    isReading: boolean;
    onRead: () => void;
    onClose: () => void;
    onSitAgain: () => void;
    /** You got up, for the first time. */
    isUp: boolean;
  };
}

interface Form {
  key: string;
  review: Review;
  isLast: boolean;
  goals: Goal[];
  /** Filled in: you are sitting beside it, or reading it again. */
  filled?: 'sitting' | 'reading';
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
  ending,
}) => {
  const isSitting = ending?.isSitting ?? false;
  const filled = isSitting ? 'sitting' : ending?.isReading ? 'reading' : undefined;
  const review = filled ? catReview(game) : openReview(game);
  const form: Form | null = review && {
    // A fresh form each time, so the paw lands again.
    key: `${filled ? 'ending' : game.story.open}-${game.story.reviews}`,
    review,
    isLast: filled !== undefined || game.story.open === 'ending',
    filled,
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
  // "Get up" is gone from under your finger, and the shop is there.
  const hasGotUp = useSettled(isSitting);
  const isCovered = form !== null || showMerits || !hasGotUp;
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
            />
          )}
        </div>
        {game.story.finished ? (
          ending ? (
            <div className="review-goal review-done">
              <button type="button" className="story-action" onClick={ending.onRead}>
                Meets expectations
              </button>
            </div>
          ) : (
            <p className="review-goal review-done">Meets expectations</p>
          )
        ) : isRevealed.goal(game) && (
          <ReviewGoal
            game={game}
            onAsk={() => updateGame(askCat)}
          />
        )}
      </div>
      {ending && <LastReview isUp={ending.isUp} />}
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
            // With the ending, it stays while you sit.
            if (!ending) setLeaving(form);
            if (sheet.filled) ending?.onSitAgain();
            else updateGame(finish);
          }}
          isFilled={sheet.filled !== undefined}
          onClose={
            sheet.filled === 'reading'
              ? () => {
                  setLeaving(form);
                  ending?.onClose();
                }
              : undefined
          }
          foot={
            ending && sheet.filled === 'sitting' ? (
              <SittingDown
                isSaid={ending.isSaid}
                onGetUp={() => {
                  setLeaving(form);
                  ending.onGetUp();
                }}
              />
            ) : undefined
          }
        />
      )}
    </div>
  );
};

export default GamePanel;
