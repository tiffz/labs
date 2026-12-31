import React, { useEffect, useState } from 'react';
import { jobData, type JobData } from '../../data/jobData';
import { getPromotionCost } from '../../systems/jobTrainingSystem';
import { calculateInterviewCost } from '../../systems/interviewSystem';
import { isTrying } from '../../game/tries';
import type { GameState } from '../../game/types';
import MaterialIcon from '../../icons/MaterialIcon';
import HeartIcon from '../../icons/HeartIcon';
import FishIcon from '../../icons/FishIcon';
import { formatAmount, formatPrice } from '../../utils/formatAmount';

interface JobPanelProps {
  game: GameState;
  /** Your boosts, so the card shows what you really earn. */
  payBoost: number;
  onPromote: (jobId: string) => void;
  onInterview: (jobId: string) => void;
}

const formatRate = (rate: number) =>
  rate < 1e6
    ? rate.toLocaleString('en-US', { maximumFractionDigits: rate < 10 ? 1 : 0 })
    : formatAmount(rate);

/** A proposal, see `TRY.md`: the dot also marks a job you hold, once you can pay for its next step. */
const isStepReady = ({ jobLevels, love }: GameState, id: string) => {
  const cost = isTrying('rules') ? getPromotionCost(id, jobLevels[id]) : null;
  return cost !== null && love >= cost;
};

/** Long enough for a run of quick clicks to stop. */
const SETTLE_MS = 700;

/** The next step in a job. Love fills it up, and then you press it. */
function StepButton({
  label,
  love,
  cost,
  rejections = 0,
  onClick,
}: {
  label: string;
  love: number;
  cost: number;
  /** Each one is worth reading, so the next click waits for it. */
  rejections?: number;
  onClick: () => void;
}) {
  const isReady = love >= cost;
  // The interview becomes the promotion under your finger, so the next click may not mean it.
  const kind = `${label.split(' ')[0]} ${rejections}`;
  const [settled, setSettled] = useState(kind);
  /** Taps left over from the run that got you hired. Each starts the wait again. */
  const [strays, setStrays] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(kind), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [kind, strays]);
  const canPress = isReady && settled === kind;
  return (
    <button
      type="button"
      className={`step-button ${isReady ? 'ready' : ''}`}
      // Not `disabled`: that would drop keyboard focus each time love runs out.
      onClick={() => {
        if (canPress) onClick();
        else if (settled !== kind && rejections === 0) setStrays((count) => count + 1);
      }}
      aria-disabled={!canPress}
    >
      <span
        className="step-fill"
        style={{ transform: `scaleX(${isReady ? 1 : love / cost})` }}
      />
      <span className="step-label">{label}</span>
      {cost > 0 && (
        <span className="step-cost">
          <HeartIcon className="step-icon" />
          {isReady ? '' : `${formatAmount(love)} / `}
          {formatPrice(cost)}
        </span>
      )}
    </button>
  );
}

/**
 * One job at a time, on one card that never changes size. Your other jobs keep paying, and their
 * icons sit on top.
 */
const JobPanel: React.FC<JobPanelProps> = ({
  game,
  payBoost,
  onPromote,
  onInterview,
}) => {
  const jobs = jobData.filter(({ id }) => game.unlockedJobs.includes(id));
  const [chosen, setChosen] = useState<string | null>(null);
  /** The newest job you hold, until you pick another. */
  const current =
    jobs.find(({ id }) => id === chosen) ??
    [...jobs].reverse().find(({ id }) => game.jobLevels[id]) ??
    jobs[0];

  const pay = (job: JobData, level: number) =>
    formatRate(job.levels[level - 1].treatsPerSecond * payBoost);
  const level = game.jobLevels[current.id] ?? 0;
  const isTop = level >= current.levels.length;
  const { lastRejectionReason: reason, rejections = 0 } = game.jobInterviews[current.id] ?? {};

  return (
    <section className="job-section" aria-label="Job">
      <div className="job-icons">
        {jobs.map((job) => (
          <button
            key={job.id}
            type="button"
            className="job-icon-button"
            aria-label={job.name}
            aria-pressed={job === current}
            title={job.name}
            onClick={() => setChosen(job.id)}
          >
            <MaterialIcon icon={job.icon} />
            {job !== current && (!game.jobLevels[job.id] || isStepReady(game, job.id)) && (
              <span className="news-dot" role="img" aria-label={game.jobLevels[job.id] ? 'Promotion ready' : 'New'} />
            )}
          </button>
        ))}
        {jobData.slice(jobs.length).map(({ id }) => (
          <span key={id} className="job-place" />
        ))}
      </div>
      <div className="job-card">
        <MaterialIcon icon={current.icon} className="job-card-icon" />
        <div className="job-card-text">
          <h2>{level ? current.levels[level - 1].title : current.name}</h2>
          {level === 0 && reason ? (
            <p className="job-reason">&ldquo;{reason}&rdquo;</p>
          ) : (
            <p>{level ? current.name : 'Now hiring'}</p>
          )}
        </div>
        <span className={`job-pay ${level ? '' : 'offered'}`}>
          {pay(current, Math.max(level, 1))}
          <FishIcon className="step-icon" />
          /s
        </span>
      </div>
      {level === 0 ? (
        <StepButton
          label="Interview"
          love={game.love}
          cost={calculateInterviewCost(current.id, rejections)}
          rejections={rejections}
          onClick={() => onInterview(current.id)}
        />
      ) : isTop ? (
        <div className="step-button step-done">Top of the ladder</div>
      ) : (
        <StepButton
          label={`Get promoted (${pay(current, level + 1)}/s)`}
          love={game.love}
          cost={getPromotionCost(current.id, level)!}
          onClick={() => onPromote(current.id)}
        />
      )}
    </section>
  );
};

export default JobPanel;
