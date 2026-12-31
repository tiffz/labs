import React, { useEffect, useRef, useState } from 'react';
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

/** The button turns pale under your finger, so you can see that it changed: longer when it now costs more. */
const REJECTED_MS = 700;
const HIRED_MS = 1500;
/** Taps closer than this are one run, and nobody reads between them. The run keeps the button pale, up to a limit. */
const RUN_MS = 400;
const LONGEST_MS = 4000;

/** The next step in a job. Love fills it up, and then you press it. What looks ready always works. */
function StepButton({
  label,
  love,
  cost,
  rejections = 0,
  isHired = false,
  onClick,
}: {
  label: string;
  love: number;
  cost: number;
  /** Each one is worth reading, so the next click waits for it. */
  rejections?: number;
  isHired?: boolean;
  onClick: () => void;
}) {
  const stage = isHired ? 'hired' : `asking ${rejections}`;
  const [settled, setSettled] = useState(stage);
  const changedAt = useRef(0);
  const lastTap = useRef(-Infinity);
  const timer = useRef(0);
  const wasPaleAtPress = useRef(false);
  const isPale = settled !== stage;
  const settleIn = (ms: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSettled(stage), ms);
  };
  useEffect(() => {
    changedAt.current = performance.now();
    timer.current = window.setTimeout(
      () => setSettled(stage),
      isHired ? HIRED_MS : REJECTED_MS
    );
    return () => window.clearTimeout(timer.current);
  }, [stage, isHired]);

  const forgetPress = () => {
    wasPaleAtPress.current = false;
  };
  const press = () => {
    const now = performance.now();
    const isRun = now - lastTap.current < RUN_MS;
    lastTap.current = now;
    const wasPale = wasPaleAtPress.current;
    forgetPress();
    if (!isPale && !wasPale && love >= cost) onClick();
    else if (isPale && isHired && isRun) {
      const age = now - changedAt.current;
      settleIn(Math.max(HIRED_MS - age, Math.min(RUN_MS, LONGEST_MS - age), 0));
    }
  };
  const isReady = love >= cost && !isPale;
  return (
    <button
      type="button"
      className={`step-button ${isReady ? 'ready' : ''}`}
      // Not `disabled`: that would drop keyboard focus each time love runs out.
      onPointerDown={() => {
        wasPaleAtPress.current = isPale;
      }}
      onPointerCancel={forgetPress}
      // A finger leaves before its click.
      onPointerLeave={(event) => event.pointerType === 'mouse' && forgetPress()}
      onKeyDown={(event) => {
        forgetPress();
        // A held key is one press.
        if (event.repeat) event.preventDefault();
      }}
      onClick={press}
      aria-disabled={!isReady}
    >
      <span
        className="step-fill"
        style={{ transform: `scaleX(${love >= cost ? 1 : love / cost})` }}
      />
      <span className="step-label">{label}</span>
      {cost > 0 && (
        <span className="step-cost">
          <HeartIcon className="step-icon" />
          {love >= cost ? '' : `${formatAmount(love)} / `}
          {formatPrice(cost)}
        </span>
      )}
    </button>
  );
}

/** A title longer than this takes two lines on a phone, and the card has no room for a third. */
const LONG_TITLE = 28;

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
  const title = level ? current.levels[level - 1].title : current.name;
  const { lastRejectionReason: reason, rejections = 0 } =
    game.jobInterviews[current.id] ?? {};

  return (
    <section className="job-section" aria-label="Job">
      <div className="job-icons">
        {jobs.map((job) => {
          const news =
            job === current
              ? ''
              : !game.jobLevels[job.id]
                ? 'new'
                : isStepReady(game, job.id)
                  ? 'promotion ready'
                  : '';
          return (
            <button
              key={job.id}
              type="button"
              className="job-icon-button"
              aria-label={news ? `${job.name}, ${news}` : job.name}
              aria-pressed={job === current}
              title={job.name}
              onClick={() => setChosen(job.id)}
            >
              <MaterialIcon icon={job.icon} />
              {news && <span className="news-dot" />}
            </button>
          );
        })}
        {jobData.slice(jobs.length).map(({ id }) => (
          <span key={id} className="job-place" />
        ))}
      </div>
      <div className="job-card">
        <MaterialIcon icon={current.icon} className="job-card-icon" />
        <div className="job-card-text">
          <h2>{title}</h2>
          {level === 0 && reason ? (
            <p className="job-reason">&ldquo;{reason}&rdquo;</p>
          ) : (
            title.length <= LONG_TITLE && (
              <p>{level ? current.name : 'Now hiring'}</p>
            )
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
          key={current.id}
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
          key={current.id}
          isHired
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
