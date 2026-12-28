import {
  type CSSProperties,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import * as copy from './copy';
import { describeBoard, describeTurn } from './describe';
import {
  DEADLINE,
  type Dir,
  type Game,
  MAX_ENERGY,
  newGame,
  play,
  type Pos,
  PROD,
  type Problem,
  SIZE,
} from './game';
import {
  BAR,
  openPacket,
  type Packet,
  type Stretch,
  submitClaim,
  total,
  verdict,
} from './packet';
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
const SWIPE_PX = 20;
/** How long a new packet button ignores clicks, so the tap that revealed it cannot also press it. */
const ARM_MS = 350;
const STRETCHES: readonly Stretch[] = [0, 1, 2];
const CELLS = Array.from({ length: SIZE * SIZE }, (_, i) => i);

const freshGame = () => newGame(Math.floor(Math.random() * 2 ** 31));
const at = (pos: Pos) => ({ '--x': pos.x, '--y': pos.y }) as CSSProperties;

const emojiFor = (problem: Problem) => {
  if (problem.kind === 'sync') return '📅';
  if (problem.kind === 'thread') return '📧';
  return ['🐛', '🔥', '🚨'][problem.size - 1];
};

const kevinFace = ({ status, load }: Game['kevin']) => {
  if (status === 'manager') return '😎';
  return load > 0 ? '😅' : '🙂';
};

/** Arrow keys, WASD, a swipe, or a tap on the side of yourself you want to go. */
function useMoves(active: boolean, move: (dir: Dir) => void) {
  const stage = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = stage.current;
    if (!active || !el) return;
    const onKey = (event: KeyboardEvent) => {
      const dir =
        KEYS[event.key.length === 1 ? event.key.toLowerCase() : event.key];
      if (!dir || event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      // One press, one turn: a held key would spend energy before you could react.
      if (!event.repeat) move(dir);
    };
    let start: { x: number; y: number } | null = null;
    const onDown = (event: PointerEvent) => {
      // A second finger or a right-click is not a move, and cancels one in progress.
      start =
        event.isPrimary && event.button === 0
          ? { x: event.clientX, y: event.clientY }
          : null;
    };
    const onUp = (event: PointerEvent) => {
      if (!start || !event.isPrimary) return;
      let dx = event.clientX - start.x;
      let dy = event.clientY - start.y;
      start = null;
      if (Math.hypot(dx, dy) < SWIPE_PX) {
        const me = player.current?.getBoundingClientRect();
        if (!me) return;
        dx = event.clientX - (me.left + me.width / 2);
        dy = event.clientY - (me.top + me.height / 2);
        if (Math.hypot(dx, dy) < me.width / 2) return;
      }
      if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 'right' : 'left');
      else move(dy > 0 ? 'down' : 'up');
    };
    const onCancel = () => {
      start = null;
    };
    window.addEventListener('keydown', onKey);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('keydown', onKey);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
    };
  }, [active, move]);
  return { stage, player };
}

/** Faded: it will sit out the next turn. Outlined: it is next to you and about to hit. */
const ticketState = ({ player }: Game, problem: Problem, gone: boolean) => {
  if (gone) return ' is-gone';
  if (problem.kind === 'thread') return '';
  if (problem.stunned) return ' is-stunned';
  const { x, y } = problem.pos;
  const near = Math.abs(x - player.x) + Math.abs(y - player.y) === 1;
  return near ? ' is-ready' : '';
};

/** The other voice: a private message, next to the company's announcement. */
const Chat = ({ text }: { text: string }) => (
  <div className="wf-chat">
    <span>kevin</span> {text}
  </div>
);

function Floor({ game, onMove }: { game: Game; onMove: (dir: Dir) => void }) {
  const { stage, player } = useMoves(true, onMove);
  const { kevin } = game;
  const left = DEADLINE - game.turn;
  // Sorted so React never reorders the nodes: a moved node loses its slide.
  const tickets = [
    ...game.problems.map((problem) => ({ problem, gone: false })),
    ...game.leaving.map((problem) => ({ problem, gone: true })),
  ].sort((a, b) => a.problem.id - b.problem.id);

  return (
    <div className="wf-floor" ref={stage}>
      <h1 className="wf-sr">Won&apos;t Fix</h1>
      <p className="wf-sr" role="status">
        {describeTurn(game)}
      </p>
      <header className="wf-hud">
        <div>
          <span className="wf-hud-label">Energy</span>
          <span
            className="wf-pips"
            role="img"
            aria-label={`${game.energy} of ${MAX_ENERGY} energy`}
          >
            {Array.from({ length: MAX_ENERGY }, (_, i) => (
              <i key={i} className={i < game.energy ? 'on' : ''} />
            ))}
          </span>
        </div>
        <div className="wf-due">
          <span className="wf-hud-label">Promo packet due</span>
          <strong data-testid="wf-turns">
            {left === 1 ? '1 turn' : `${left} turns`}
          </strong>
        </div>
      </header>

      <div className="wf-board" role="img" aria-label={describeBoard(game)}>
        {CELLS.map((i) => (
          <div key={i} className="wf-cell" />
        ))}
        <div className="wf-piece wf-prod" style={at(PROD)}>
          <span className="wf-emoji">🚀</span>
          <span className="wf-tag">Prod</span>
        </div>
        {tickets.map(({ problem, gone }) => (
          <div
            key={problem.id}
            className={`wf-piece wf-ticket wf-${problem.kind}-${problem.size}${ticketState(game, problem, gone)}`}
            style={at(problem.pos)}
          >
            <span className="wf-emoji">{emojiFor(problem)}</span>
            <span className="wf-tag">{copy.label(problem)}</span>
          </div>
        ))}
        {kevin.status !== 'leave' && (
          <div
            className={`wf-piece wf-person wf-kevin-${kevin.status}`}
            style={at(kevin.pos)}
            data-testid="wf-kevin"
          >
            <span className="wf-emoji">{kevinFace(kevin)}</span>
            <span className="wf-tag">
              {kevin.status === 'manager' ? 'Kevin, Mgr' : 'Kevin'}
            </span>
            {kevin.says && (
              <span
                className={`wf-says${kevin.pos.y === 0 ? ' is-below' : ''}${kevin.pos.x === SIZE - 1 ? ' is-left' : ''}${kevin.pos.x === 0 ? ' is-right' : ''}`}
              >
                {kevin.says}
              </span>
            )}
          </div>
        )}
        <div
          className="wf-piece wf-person wf-you"
          style={at(game.player)}
          ref={player}
          data-testid="wf-you"
          data-pos={`${game.player.x},${game.player.y}`}
        >
          <span className="wf-emoji">🧑‍💼</span>
          <span className="wf-tag">You</span>
          {game.cost > 0 && (
            <span className="wf-cost" key={game.turn}>
              -{game.cost}
            </span>
          )}
        </div>
      </div>

      <div
        className={`wf-news${game.newsTurn < game.turn ? ' is-old' : ''}`}
        aria-live="polite"
      >
        <p key={game.newsTurn}>{game.news[0].text}</p>
        {game.news[0].kevin && <Chat text={game.news[0].kevin} />}
        {game.news.slice(1, 2).map(({ text }) => (
          <p key={text}>{text}</p>
        ))}
      </div>
    </div>
  );
}

function PromoPacket({
  game,
  onRestart,
}: {
  game: Game;
  onRestart: () => void;
}) {
  const [packet, setPacket] = useState<Packet>(() => openPacket(game));
  const claim = packet.claims[packet.reviews.length];
  const result = claim ? null : verdict(game, packet);
  const heading = useRef<HTMLHeadingElement>(null);
  const [armedFor, setArmedFor] = useState(-1);
  const step = packet.reviews.length;
  const armed = armedFor === step;
  useEffect(() => {
    const timer = window.setTimeout(() => setArmedFor(step), ARM_MS);
    return () => window.clearTimeout(timer);
  }, [step]);
  // The claim buttons unmount as they are used, so put focus back somewhere that still exists.
  useEffect(() => heading.current?.focus(), [packet.reviews.length]);

  return (
    <div className="wf-packet">
      <h1 ref={heading} tabIndex={-1}>
        {result ? result.title : 'Your promo packet'}
      </h1>
      <p className="wf-lede">
        {result
          ? result.body
          : game.burnedOut
            ? `You ran out of energy on ${game.costBy} and went home. This packet cannot be approved. It is still required.`
            : 'Describe your impact in the strongest terms Kevin will sign. He has limits. Disputed claims count for nothing.'}
      </p>
      {result && <Chat text={result.kevin} />}
      <p className="wf-score">
        Impact <strong data-testid="wf-impact">{total(packet)}</strong>{' '}
        {game.burnedOut ? 'earned, for the record' : `of ${BAR} needed`}
      </p>
      <ol className="wf-claims">
        {packet.reviews.length === 0 && (
          <li>
            <Chat text={packet.opening} />
          </li>
        )}
        {packet.reviews.map((review, i) => (
          <li
            key={packet.claims[i].id}
            className={review.accepted ? 'wf-review' : 'wf-review is-void'}
          >
            <span className="wf-line">
              {packet.claims[i].lines[review.stretch]}
            </span>
            <span className="wf-points">
              {review.accepted ? `+${review.points}` : 'Disputed'}
            </span>
            <Chat text={review.kevin} />
          </li>
        ))}
      </ol>
      {claim && (
        <section
          className="wf-claim"
          aria-label={`Claim ${packet.reviews.length + 1} of ${packet.claims.length}`}
        >
          <h2>
            <span className="wf-hud-label">
              Claim {step + 1} of {packet.claims.length}
            </span>
            {claim.happened}
          </h2>
          {STRETCHES.map((stretch) => (
            <button
              key={stretch}
              type="button"
              disabled={!armed}
              onClick={() => setPacket(submitClaim(packet, stretch))}
            >
              <span>{claim.lines[stretch]}</span>
              <span className="wf-points">+{claim.worth * (stretch + 1)}</span>
            </button>
          ))}
          {step < packet.claims.length - 1 && (
            <p className="wf-next">
              Still to claim:{' '}
              {packet.claims
                .slice(step + 1)
                .map(
                  ({ happened, worth }) =>
                    `${happened.replace(/\.$/, '')} (+${worth} to +${worth * 3})`
                )
                .join('; ')}
            </p>
          )}
        </section>
      )}
      {result && (
        <button
          type="button"
          className="wf-again"
          disabled={!armed}
          onClick={onRestart}
        >
          Next quarter
        </button>
      )}
    </div>
  );
}

export default function WontFix() {
  const [game, setGame] = useState<Game>(freshGame);
  const move = useCallback(
    (dir: Dir) => setGame((before) => play(before, dir)),
    []
  );
  return (
    <main id="main" className="wf">
      {game.phase === 'floor' ? (
        <Floor game={game} onMove={move} />
      ) : (
        <PromoPacket game={game} onRestart={() => setGame(freshGame())} />
      )}
    </main>
  );
}
