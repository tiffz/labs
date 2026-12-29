import { useCallback, useEffect, useRef, useState } from 'react';
import * as copy from './copy';
import { describe, placeName } from './describe';
import {
  approved,
  APPROVALS_NEEDED,
  type Dir,
  distance,
  type Game,
  goal,
  maxEnergy,
  newGame,
  type PerkKind,
  play,
  pressTheButton,
  rideLift,
  route,
  STEP,
} from './game';
import type { Pos } from './floor';
import { createScene, type Scene } from './scene';
import { createSound, type Sound } from './sound';
import './wontfix.css';

const KEYS: Record<string, Dir> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
};
const STEP_MS = 110;
/** How long a new screen ignores input, so the press that ended the floor cannot also answer it. */
const ARM_MS = 500;

/** `?seed=` replays one exact floor. */
function freshGame(): Game {
  const seed = Number(new URLSearchParams(window.location.search).get('seed'));
  return newGame(seed || Math.floor(Math.random() * 2 ** 31));
}

const occupied = (game: Game, dir: Dir) =>
  game.problems.some(
    ({ pos }) =>
      pos.x === game.player.x + STEP[dir].x &&
      pos.y === game.player.y + STEP[dir].y
  );
const step = (from: Pos, dir: Dir): Pos => ({
  x: from.x + STEP[dir].x,
  y: from.y + STEP[dir].y,
});
/** Whether a walk should stop here, so nothing happens to you while you are not looking. Something at your
 * heels is no reason to stop, as long as the next step leaves it behind. */
const interrupts = (before: Game, after: Game, next?: Dir) =>
  after.cost > 0 ||
  after.phase !== 'floor' ||
  (after.alarm &&
    (!next ||
      after.problems.some(
        (it) => it.ready && distance(it.pos, step(after.player, next)) <= 1
      ))) ||
  (after.player.x === before.player.x && after.player.y === before.player.y) ||
  (after.newsTurn === after.turn && (after.news[0].rank ?? 1) >= 3);

export default function WontFix() {
  const [game, setGame] = useState<Game>(freshGame);
  const latest = useRef(game);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene | null>(null);
  const path = useRef<Dir[]>([]);
  const pressed = useRef(false);
  const following = useRef(false);
  const sound = useRef<Sound | null>(null);
  const [muted, setMuted] = useState(false);

  const show = useCallback((next: Game) => {
    latest.current = next;
    setGame(next);
  }, []);
  /** Plays a turn. Returns false if whatever is moving you should stop. */
  const move = useCallback(
    (dir: Dir, next?: Dir) => {
      const before = latest.current;
      const after = play(before, dir);
      sound.current?.turn(before, after);
      show(after);
      return !interrupts(before, after, next);
    },
    [show]
  );

  useEffect(() => {
    if (!canvas.current) return;
    const noise = (sound.current = createSound());
    setMuted(noise.muted);
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stage = (scene.current = createScene(canvas.current));
    let frame = 0;
    const loop = (now: number) => {
      stage.draw(latest.current, now, calm.matches);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      noise.close();
    };
  }, []);

  useEffect(() => {
    let last = 0;
    let halted = false;
    const onKey = (event: KeyboardEvent) => {
      const dir = KEYS[event.key] ?? KEYS[event.key.toLowerCase()];
      if (!dir || event.metaKey || event.ctrlKey || event.altKey) return;
      if (latest.current.phase !== 'floor') return;
      event.preventDefault();
      sound.current?.wake();
      path.current = [];
      following.current = false;
      // A held key walks, but it never shoves, and it lets go when something happens.
      if (!event.repeat) halted = false;
      else if (
        halted ||
        event.timeStamp - last < STEP_MS ||
        occupied(latest.current, dir)
      )
        return;
      last = event.timeStamp;
      if (!move(dir, dir)) halted = true;
    };
    window.addEventListener('keydown', onKey);
    const timer = window.setInterval(() => {
      if (following.current) {
        // You tapped the arrow, so keep going its way until something happens.
        const to = goal(latest.current);
        path.current = to ? route(latest.current, to) : [];
        if (path.current.length < 2) following.current = false;
        // Whether to shove a thing is always up to you.
        if (
          path.current.length === 1 &&
          occupied(latest.current, path.current[0])
        )
          path.current = [];
      }
      const [dir, ...rest] = path.current;
      if (!dir) return;
      const lastStep = rest.length === 0;
      path.current = rest;
      if (!lastStep && occupied(latest.current, dir)) {
        path.current = [];
        following.current = false;
        return;
      }
      const goesOn = move(dir, rest[0]);
      if (!goesOn) following.current = false;
      // You tapped the thing itself, so its being ready for you is no reason to stop short of it.
      const next = path.current[0];
      const onIt = path.current.length === 1 && occupied(latest.current, next);
      if (!goesOn && !(onIt && latest.current.cost === 0)) path.current = [];
    }, STEP_MS);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearInterval(timer);
    };
  }, [move]);

  const [line] = game.news;
  const have = approved(game);
  return (
    <main
      id="main"
      className="wf"
      data-phase={game.phase}
      data-turn={game.turn}
    >
      <div
        className="wf-stage"
        onPointerDown={() => {
          pressed.current = true;
        }}
        onPointerUp={(event) => {
          // A press that began on a control and slid off it is not a tap on the floor.
          const began = pressed.current;
          pressed.current = false;
          if (!began) return;
          if (
            !event.isPrimary ||
            event.button !== 0 ||
            !scene.current ||
            game.phase !== 'floor'
          )
            return;
          sound.current?.wake();
          following.current = scene.current.onArrow(
            event.clientX,
            event.clientY
          );
          path.current = route(
            latest.current,
            scene.current.cellFrom(event.clientX, event.clientY)
          );
        }}
      >
        <canvas
          ref={canvas}
          role="img"
          aria-label="The office floor, seen from above"
          aria-describedby="wf-view"
        />
        <p id="wf-view" className="wf-hidden" data-testid="wf-view">
          {describe(game)}
        </p>
        <div className="wf-hud" inert={game.phase !== 'floor'}>
          <div>
            Energy
            <Pips
              count={game.energy}
              of={maxEnergy(game)}
              label={`${game.energy} of ${maxEnergy(game)} energy`}
            />
            <span className="wf-place">{placeName(game)}</span>
            {game.docs.length > 0 && (
              <span className="wf-place">
                Holding “{game.docs[game.docs.length - 1]}”
                {game.docs.length > 1 && ` and ${game.docs.length - 1} more`}
              </span>
            )}
          </div>
          <div className="wf-right">
            {copy.TASKS[game.reorgs].ask}
            <button
              type="button"
              className="wf-press"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() =>
                game.phase === 'floor' && show(pressTheButton(latest.current))
              }
            >
              <TheButton {...copy.TASKS[game.reorgs].button} />
            </button>
            <Pips
              count={have}
              of={APPROVALS_NEEDED}
              label={`${have} of ${APPROVALS_NEEDED} approvals`}
              stamps
            />
          </div>
        </div>
        <button
          type="button"
          className="wf-mute"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => {
            setMuted(sound.current?.toggle() ?? muted);
            sound.current?.wake();
          }}
        >
          {muted ? 'Sound off' : 'Sound on'}
        </button>
        {game.phase !== 'floor' && (
          <Ending
            game={game}
            onNext={(perk) => {
              sound.current?.hush();
              show(game.phase === 'lift' ? rideLift(game, perk) : freshGame());
            }}
          />
        )}
      </div>
      <div
        className={`wf-log${game.newsTurn < game.turn - 2 ? ' is-old' : ''}`}
        aria-live="polite"
      >
        <p>{line.text}</p>
        {line.kevin && (
          <p className="wf-kevin">
            <b>kevin</b> {line.kevin}
          </p>
        )}
      </div>
    </main>
  );
}

function Pips({
  count,
  of,
  label,
  stamps,
}: {
  count: number;
  of: number;
  label: string;
  stamps?: boolean;
}) {
  return (
    <span
      className={stamps ? 'wf-pips is-stamps' : 'wf-pips'}
      role="img"
      aria-label={label}
    >
      {Array.from({ length: of }, (_, i) => (
        <i key={i} className={i < count ? 'is-on' : ''} />
      ))}
    </span>
  );
}

/** The thing all of this is about. */
function TheButton({ label, color }: { label: string; color: string }) {
  return (
    <span className="wf-the-button" style={{ background: color }}>
      {label}
    </span>
  );
}

function Ending({
  game,
  onNext,
}: {
  game: Game;
  onNext: (perk?: PerkKind) => void;
}) {
  const [armed, setArmed] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  // Wait for a pause in the tapping, or the walk that ended the floor also picks your card.
  useEffect(() => {
    if (armed) {
      card.current?.querySelector('button')?.focus();
      return;
    }
    let timer = window.setTimeout(() => setArmed(true), ARM_MS);
    const wait = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setArmed(true), ARM_MS);
    };
    window.addEventListener('pointerdown', wait, true);
    window.addEventListener('keydown', wait, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', wait, true);
      window.removeEventListener('keydown', wait, true);
    };
  }, [armed]);
  /** The keys that walk also move between the cards. */
  const onKeyDown = (event: React.KeyboardEvent) => {
    const dir = KEYS[event.key] ?? KEYS[event.key.toLowerCase()];
    if (!dir) return;
    const buttons = [...(card.current?.querySelectorAll('button') ?? [])];
    const now = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = dir === 'up' || dir === 'left' ? -1 : 1;
    buttons[(now + step + buttons.length) % buttons.length]?.focus();
    event.preventDefault();
  };
  const { title, body, action } = copy.ending(game);
  const after = copy.TASKS[game.reorgs + 1]?.button ?? copy.FINAL_BUTTON;
  return (
    // The arrow keys walk between the cards, as they do on the floor.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      className="wf-ending"
      ref={card}
      role="dialog"
      aria-labelledby="wf-ending-title"
      onKeyDown={onKeyDown}
    >
      <h1 id="wf-ending-title">{title}</h1>
      {game.phase !== 'home' && (
        <p className="wf-change">
          <TheButton
            {...copy.TASKS[game.phase === 'lift' ? game.reorgs : 0].button}
          />
          <span aria-hidden="true">→</span>
          <TheButton {...after} />
        </p>
      )}
      <p>{body}</p>
      {game.phase === 'lift' ? (
        game.offer.map((perk) => (
          <button
            key={perk}
            type="button"
            className="wf-perk"
            disabled={!armed}
            onClick={() => onNext(perk)}
          >
            <b>{copy.PERKS[perk].name}</b>
            {copy.PERKS[perk].does}
          </button>
        ))
      ) : (
        <button type="button" disabled={!armed} onClick={() => onNext()}>
          {action}
        </button>
      )}
    </div>
  );
}
