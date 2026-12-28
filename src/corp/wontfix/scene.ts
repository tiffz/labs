/** Draws the floor to a canvas. Reads the game, never changes it. */
import { CARPETS, drawSprites, type Sprites } from './art';
import {
  at,
  cellAt,
  HEIGHT,
  inside,
  type Pos,
  propOn,
  roomAt,
  WIDTH,
} from './floor';
import * as copy from './copy';
import {
  approved,
  APPROVALS_NEEDED,
  type Dir,
  type Game,
  type GameEvent,
  goal,
  preview,
  type Problem,
  sees,
  STEP,
  type Want,
  wayTo,
} from './game';

/** Whether someone or something is standing here. */
const taken = (game: Game, p: Pos) =>
  [
    game.player,
    game.kevin.pos,
    ...game.problems.map((it) => it.pos),
    ...game.approvers.map((it) => it.pos),
  ].some((it) => it.x === p.x && it.y === p.y);

/** Tiles across the shorter side of the view. */
const VIEW = 11;
const DARK = '#0b0d17';

export type Scene = {
  draw: (game: Game, now: number, calm: boolean) => void;
  /** The floor cell under a point on the page. */
  cellFrom: (clientX: number, clientY: number) => Pos;
  /** Whether that point is on, or right beside, the yellow arrow. */
  onArrow: (clientX: number, clientY: number) => boolean;
};
type Actor = {
  key: string;
  sprite: string;
  pos: Pos;
  faded?: boolean;
  still?: boolean;
  flip?: boolean;
  mark?: Mark;
  /** How far through a job, from 0 to 1. */
  busy?: number;
  /** About to hit you. */
  danger?: boolean;
};
type Mark = 'ask' | 'done' | Bubble;
/** What an approver is waiting for, shown over them once you have asked. */
type Bubble = 'noBugs' | 'meeting' | 'doc' | 'noFire';
const BUBBLE: Record<Want, Bubble> = {
  clean: 'noBugs',
  meeting: 'meeting',
  doc: 'doc',
  prod: 'noFire',
};
const BUBBLE_SPRITE: Record<Bubble, string> = {
  noBugs: 'bug',
  meeting: 'sync',
  doc: 'doc',
  noFire: 'outage',
};
const TONES = { good: '#8df0a4', bad: '#ff8a7a', plain: '#e9e4d4' };
type Floating = {
  text: string;
  color: string;
  pos: Pos;
  from: number;
  until: number;
  big: boolean;
  turn: number;
};
type Bit = {
  x: number;
  y: number;
  dx: number;
  dy: number;
  color: string;
  from: number;
};
const FLOAT_MS = 1100;
const BIT_MS = 420;

const problemSprite = ({ kind, size }: Problem) =>
  kind === 'bug' ? ['bug', 'p1', 'outage'][size - 1] : kind;

function actors(game: Game): Actor[] {
  const list: Actor[] = [];
  for (const it of game.items)
    list.push({
      key: `i${it.id}`,
      sprite: it.kind === 'coffee' ? 'coffee_cup' : 'doc',
      pos: it.pos,
      still: true,
    });
  for (const it of game.approvers)
    list.push({
      key: it.kind,
      sprite: it.kind,
      pos: it.pos,
      mark: it.approved
        ? 'done'
        : it.met && it.wants[0]
          ? BUBBLE[it.wants[0]]
          : 'ask',
    });
  for (const it of game.problems)
    list.push({
      key: `p${it.id}`,
      sprite: problemSprite(it),
      pos: it.pos,
      faded: !it.awake || it.stunned > 0,
      danger: it.ready,
    });
  const { kevin } = game;
  if (kevin.status !== 'leave')
    list.push({
      key: 'kevin',
      sprite: kevin.status === 'manager' ? 'manager' : 'kevin',
      pos: kevin.pos,
      busy: kevin.load > 0 ? kevin.clock / kevin.needs : undefined,
    });
  return list.filter((it) => sees(game, it.pos));
}

const noise = (x: number, y: number) =>
  (((x * 73856093) ^ (y * 19349663)) >>> 0) % 97;

function drawCell(
  g: CanvasRenderingContext2D,
  game: Game,
  x: number,
  y: number,
  X: number,
  Y: number
) {
  const { floor } = game;
  const open = (dx: number, dy: number) => cellAt(floor, x + dx, y + dy) > 0;
  const fill = (
    color: string,
    dx: number,
    dy: number,
    w: number,
    h: number
  ) => {
    g.fillStyle = color;
    g.fillRect(X + dx, Y + dy, w, h);
  };
  const cell = cellAt(floor, x, y);
  if (cell > 0) {
    const kind: keyof typeof CARPETS =
      cell < 3 ? 'hall' : floor.rooms[cell - 3].kind;
    const [base, light, dark] = CARPETS[kind];
    fill(base, 0, 0, 16, 16);
    if (kind === 'kitchen') {
      if ((x + y) % 2) fill(light, 0, 0, 16, 16);
      fill(dark, 0, 15, 16, 1);
      fill(dark, 15, 0, 1, 16);
    } else if (kind === 'hall') {
      fill(dark, 0, 7, 16, 1);
      fill(dark, 0, 15, 16, 1);
      fill(dark, y % 2 ? 4 : 11, 0, 1, 7);
      fill(dark, y % 2 ? 11 : 4, 8, 1, 7);
    } else {
      for (let i = 0; i < 5; i++)
        fill(
          light,
          noise(x * 5 + i, y * 3 + i) % 15,
          (noise(x * 5 + i, y * 3 + i) * 7) % 15,
          2,
          1
        );
      for (let i = 0; i < 4; i++)
        fill(
          dark,
          (noise(x + i * 9, y * 7 + i) * 3) % 15,
          noise(x + i * 9, y * 7 + i) % 15,
          1,
          1
        );
    }
    if (!open(0, -1)) fill('rgba(8,10,22,.38)', 0, 0, 16, 4);
    if (!open(-1, 0)) fill('rgba(8,10,22,.22)', 0, 0, 2, 16);
    if (cell === 2) {
      if (open(0, -1)) {
        fill('#c79a5b', 0, 6, 16, 4);
        fill('#8a6335', 0, 9, 16, 1);
      } else {
        fill('#c79a5b', 6, 0, 4, 16);
        fill('#8a6335', 9, 0, 1, 16);
      }
    }
  } else if (open(0, 1)) {
    // A wall you can see the front of.
    fill('#262d49', 0, -4, 16, 6);
    fill('#3d4770', 0, 1, 16, 1);
    fill('#b9b2a0', 0, 2, 16, 10);
    fill('#cfc8b4', 0, 2, 16, 2);
    fill('#7d7768', 0, 12, 16, 4);
    fill('#a19a88', 15, 4, 1, 8);
    if (noise(x, y) % 5 === 0 && !propOn(floor, { x, y })) {
      fill('#5b6fa8', 3, 4, 9, 6);
      fill('#e9e4d4', 5, 6, 5, 1);
    }
  } else {
    fill('#262d49', 0, 0, 16, 16);
    if (open(1, 0)) fill('#2e3658', 13, 0, 3, 16);
    if (open(-1, 0)) fill('#2e3658', 0, 0, 3, 16);
    if (open(0, -1)) fill('#2e3658', 0, 0, 16, 3);
  }
}

function drawMark(
  g: CanvasRenderingContext2D,
  sheet: Sprites,
  mark: Mark,
  X: number,
  Y: number
) {
  const fill = (
    color: string,
    dx: number,
    dy: number,
    w: number,
    h: number
  ) => {
    g.fillStyle = color;
    g.fillRect(X + dx, Y + dy, w, h);
  };
  if (mark in BUBBLE_SPRITE) {
    fill('#f4f1e6', 0, -13, 16, 15);
    fill('#f4f1e6', 6, 2, 4, 2);
    g.drawImage(
      sheet[BUBBLE_SPRITE[mark as Bubble]],
      0,
      5,
      16,
      18,
      X + 2,
      Y - 13,
      12,
      14
    );
    if (mark === 'noBugs' || mark === 'noFire')
      for (let i = 0; i < 12; i++) fill('#d1332a', 2 + i, -12 + i, 2, 2);
  } else if (mark === 'ask') {
    fill(DARK, 5, -5, 6, 9);
    fill('#ffd35c', 6, -4, 4, 1);
    fill('#ffd35c', 9, -3, 1, 2);
    fill('#ffd35c', 7, -1, 2, 1);
    fill('#ffd35c', 7, 0, 1, 1);
    fill('#ffd35c', 7, 2, 1, 1);
  } else {
    fill(DARK, 4, -4, 8, 7);
    fill('#6ee08a', 5, -1, 1, 1);
    fill('#6ee08a', 6, 0, 1, 1);
    fill('#6ee08a', 7, 1, 1, 1);
    fill('#6ee08a', 8, 0, 1, 1);
    fill('#6ee08a', 9, -1, 1, 1);
    fill('#6ee08a', 10, -2, 1, 1);
  }
}

export function createScene(canvas: HTMLCanvasElement): Scene {
  const g = canvas.getContext('2d') as CanvasRenderingContext2D;
  const sheet: Sprites = drawSprites();
  const shown = new Map<string, Pos>();
  let camera: Pos | null = null;
  let floor: Game['floor'] | null = null;
  let scale = 3;
  let origin: Pos = { x: 0, y: 0 };
  let lastEvents: GameEvent[] | null = null;
  let floating: Floating[] = [];
  let bits: Bit[] = [];
  let shakeUntil = 0;
  let arrow: Pos | null = null;
  let latest: Game | null = null;
  let guided: { game: Game | null; way: Pos[]; seesIt: boolean } = {
    game: null,
    way: [],
    seesIt: true,
  };
  let hurtAt = -1e9;

  const ease = (from: Pos, to: Pos, rate: number) => {
    from.x += (to.x - from.x) * rate;
    from.y += (to.y - from.y) * rate;
    if (Math.abs(to.x - from.x) + Math.abs(to.y - from.y) < 0.02)
      Object.assign(from, to);
  };

  /** Yellow arrow towards the next thing you need. Lights all the way to the elevator once you can take it. */
  const guide = (game: Game, now: number, calm: boolean) => {
    if (guided.game !== game) {
      const to = goal(game);
      guided = {
        game,
        way: to && game.phase === 'floor' ? wayTo(game, to) : [],
        seesIt: to ? sees(game, to) : true,
      };
    }
    arrow = null;
    latest = game;
    const { way, seesIt } = guided;
    const { x: ox, y: oy } = origin;
    const going = approved(game) >= APPROVALS_NEEDED;
    if (going)
      way.forEach((p, i) => {
        const lit = calm || Math.floor(now / 90) % 8 === i % 8;
        g.fillStyle = lit ? '#ffd35c' : 'rgba(255,211,92,.35)';
        g.fillRect(ox + p.x * 16 + 6, oy + p.y * 16 + 7, 4, 3);
      });
    // The first thing to read is the bug beside you, so the arrow waits.
    const firstBug =
      game.reorgs === 0 &&
      game.stats.reassigned + game.stats.fixed + game.stats.passedOn === 0;
    if (seesIt || way.length < 2 || (firstBug && game.turn < 8)) return;
    // The first doorway on the way, or a few steps on when you are already in the hall.
    const door = way.findIndex((p) => cellAt(game.floor, p.x, p.y) === 2);
    const i =
      door >= 0 && sees(game, way[door]) ? door : Math.min(3, way.length - 1);
    const p = way[i];
    // Never cover up what is in the way. It is the more useful thing to see, and to tap.
    if (taken(game, p)) return;
    arrow = p;
    const from = way[i - 1] ?? game.player;
    const dx = Math.sign(p.x - from.x);
    const dy = Math.sign(p.y - from.y);
    const hop = calm ? 0 : Math.round(Math.sin(now / 160) * 2);
    const X = ox + p.x * 16 + 8 + dx * hop;
    const Y = oy + p.y * 16 + 8 + dy * hop;
    for (const [grow, color] of [
      [1, DARK],
      [0, '#ffd35c'],
    ] as const) {
      g.fillStyle = color;
      for (let k = -4; k <= 4; k++) {
        // A chevron, 9 across, pointing the way you should go.
        const along = 3 - Math.abs(k);
        const cx = X + (dx ? dx * along : k);
        const cy = Y + (dy ? dy * along : k);
        g.fillRect(cx - 1 - grow, cy - 1 - grow, 3 + grow * 2, 3 + grow * 2);
      }
    }
  };

  /** Where each thing beside you would go if you shoved it, and the price if it would not budge. */
  const forecast = (game: Game) => {
    const { x: ox, y: oy } = origin;
    for (const dir of Object.keys(STEP) as Dir[]) {
      const spot = {
        x: game.player.x + STEP[dir].x,
        y: game.player.y + STEP[dir].y,
      };
      const problem = game.problems.find(
        (it) => it.pos.x === spot.x && it.pos.y === spot.y
      );
      const shove = problem && preview(game, problem, dir);
      if (!shove) continue;
      g.fillStyle = 'rgba(233,228,212,.75)';
      let { x, y } = spot;
      while (x !== shove.to.x || y !== shove.to.y) {
        x += STEP[dir].x;
        y += STEP[dir].y;
        if (!sees(game, { x, y })) break;
        g.fillRect(ox + x * 16 + 7, oy + y * 16 + 7, 2, 2);
      }
      if (shove.cost > 0) {
        // The price, in the same pips as your energy.
        const X = ox + spot.x * 16 + 8 - shove.cost * 3;
        // On the far side from you, so the price never covers a face.
        const Y = oy + spot.y * 16 + (dir === 'up' ? -6 : 14);
        g.fillStyle = DARK;
        g.fillRect(X - 1, Y - 1, shove.cost * 6 + 1, 7);
        g.fillStyle = '#f2b544';
        for (let i = 0; i < shove.cost; i++) g.fillRect(X + i * 6, Y, 5, 5);
      }
    }
  };

  const react = (game: Game, now: number) => {
    let delay = 0;
    for (const { stamp, pos, amount } of game.events) {
      if (!sees(game, pos)) continue;
      const { text, tone } = copy.STAMPS[stamp];
      const words = amount ? `${tone === 'good' ? '+' : '-'}${amount}` : text;
      // One stamp at a time in the same spot, so none hides another.
      // A new word takes over from an old one nearby, so they never pile up.
      floating = floating.filter(
        (it) =>
          now < it.until &&
          (it.from > now ||
            Math.abs(it.pos.x - pos.x) > 5 ||
            Math.abs(it.pos.y - pos.y) > 1)
      );
      floating.push({
        text: words,
        color: TONES[tone],
        pos,
        from: now + delay,
        until: now + delay + FLOAT_MS + (stamp === 'approved' ? 500 : 0),
        big: stamp === 'approved',
        turn: game.turn,
      });
      delay += 180;
      if (stamp === 'hit') {
        hurtAt = now;
        shakeUntil = now + 180;
      }
      if (stamp === 'wall' || stamp === 'fixed' || stamp === 'left')
        shakeUntil = now + 90;
      const count =
        {
          fixed: 14,
          approved: 18,
          wall: 6,
          reassigned: 8,
          duplicate: 8,
          left: 16,
        }[stamp as string] ?? 0;
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        const speed = 10 + ((i * 7) % 5) * 4;
        bits.push({
          x: pos.x * 16 + 8,
          y: pos.y * 16 + 4,
          dx: Math.cos(angle) * speed,
          dy: Math.sin(angle) * speed,
          color: i % 3 ? TONES[tone] : '#f2b544',
          from: now,
        });
      }
    }
  };

  const draw: Scene['draw'] = (game, now, calm) => {
    const ratio = window.devicePixelRatio || 1;
    const box = canvas.getBoundingClientRect();
    const w = Math.round(box.width * ratio);
    const h = Math.round(box.height * ratio);
    if (w === 0 || h === 0) return;
    if (canvas.width !== w || canvas.height !== h)
      Object.assign(canvas, { width: w, height: h });
    if (floor !== game.floor) {
      floor = game.floor;
      camera = null;
      shown.clear();
      floating = [];
      bits = [];
    }
    if (game.events !== lastEvents) {
      lastEvents = game.events;
      react(game, now);
    }
    scale = Math.max(1, Math.floor(Math.min(w, h) / (16 * VIEW)));
    // A room that fits the view sits still in the middle of it. Anything bigger follows you.
    const room = roomAt(game.floor, game.player);
    const centre = (from: number, size: number, view: number, you: number) =>
      size + 2 <= view ? from + (size - 1) / 2 : you;
    const aim = room
      ? {
          x: centre(room.x, room.w, w / scale / 16, game.player.x),
          y: centre(room.y, room.h, h / scale / 16, game.player.y),
        }
      : game.player;
    // A new floor opens already in place, so a quick first tap lands on what it was aimed at.
    camera ??= { ...aim };
    ease(camera, aim, calm ? 1 : 0.14);
    origin = {
      x: Math.round(w / 2 / scale - camera.x * 16 - 8),
      y: Math.round(h / 2 / scale - camera.y * 16 - 8),
    };
    if (!calm && now < shakeUntil) {
      origin.x += Math.round(Math.sin(now / 9) * 1.5);
      origin.y += Math.round(Math.cos(now / 7) * 1.5);
    }
    const { x: ox, y: oy } = origin;
    g.imageSmoothingEnabled = false;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = DARK;
    g.fillRect(0, 0, w, h);
    g.setTransform(scale, 0, 0, scale, 0, 0);

    const x0 = Math.max(0, Math.floor(-ox / 16) - 1);
    const y0 = Math.max(0, Math.floor(-oy / 16) - 1);
    const x1 = Math.min(WIDTH - 1, x0 + Math.ceil(w / scale / 16) + 2);
    const y1 = Math.min(HEIGHT - 1, y0 + Math.ceil(h / scale / 16) + 2);
    const eachCell = (visit: (x: number, y: number) => void) => {
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) if (game.seen[at(x, y)]) visit(x, y);
    };
    // The part you have not seen: ceiling tiles, faint, so the dark reads as more office.
    g.fillStyle = '#10131f';
    for (let y = y0 - 2; y <= y0 + Math.ceil(h / scale / 16) + 3; y++)
      g.fillRect(0, oy + y * 16, w / scale + 1, 1);
    for (let x = x0 - 2; x <= x0 + Math.ceil(w / scale / 16) + 3; x++)
      g.fillRect(ox + x * 16, 0, 1, h / scale + 1);
    eachCell((x, y) => drawCell(g, game, x, y, ox + x * 16, oy + y * 16));

    const live = actors(game);
    live.push({
      key: 'you',
      sprite: 'me',
      pos: game.player,
      flip: game.facing < 0,
    });
    const props = game.floor.props
      .filter((it) => game.seen[at(it.x, it.y)])
      .map((it): Actor => ({ key: '', sprite: it.kind, pos: it, still: true }));
    const marks: (() => void)[] = [];
    for (const it of [...props, ...live].sort((a, b) => a.pos.y - b.pos.y)) {
      let spot = it.pos;
      if (it.key) {
        const last = shown.get(it.key) ?? { ...it.pos };
        shown.set(it.key, last);
        ease(last, it.pos, calm ? 1 : 0.3);
        spot = last;
        g.fillStyle = 'rgba(8,10,22,.4)';
        g.fillRect(
          Math.round(ox + spot.x * 16) + 3,
          Math.round(oy + spot.y * 16) + 13,
          10,
          2
        );
      }
      const bob =
        !calm && !it.still && (now / 420 + ((it.pos.x * 3) % 2)) % 2 < 1
          ? 1
          : 0;
      const X = Math.round(ox + spot.x * 16);
      const Y =
        Math.round(oy + spot.y * 16 - 8) +
        (it.sprite === 'board' ? 1 : 0) -
        bob;
      g.save();
      if (it.faded) g.globalAlpha = 0.6;
      if (it.flip) {
        g.translate(X * 2 + 16, 0);
        g.scale(-1, 1);
      }
      g.drawImage(sheet[it.sprite], X, Y);
      g.restore();
      const { mark } = it;
      const { busy } = it;
      if (busy !== undefined)
        marks.push(() => {
          g.fillStyle = DARK;
          g.fillRect(X + 1, Y - 3, 14, 4);
          g.fillStyle = '#9ad0c2';
          g.fillRect(X + 2, Y - 2, Math.max(1, Math.round(busy * 12)), 2);
        });
      if (it.danger)
        marks.push(() => {
          // Red corners on its square, so nothing hides behind the warning.
          const x = Math.round(ox + spot.x * 16);
          const y = Math.round(oy + spot.y * 16);
          const out = !calm && now % 500 < 250 ? 1 : 0;
          g.fillStyle = '#ff5a4a';
          for (const [cx, cy, dx, dy] of [
            [x - out, y - 2 - out, 1, 1],
            [x + 16 + out, y - 2 - out, -1, 1],
            [x - out, y + 16 + out, 1, -1],
            [x + 16 + out, y + 16 + out, -1, -1],
          ]) {
            g.fillRect(dx > 0 ? cx : cx - 5, dy > 0 ? cy : cy - 2, 5, 2);
            g.fillRect(dx > 0 ? cx : cx - 2, dy > 0 ? cy : cy - 5, 2, 5);
          }
        });
      if (mark) {
        // If you are standing where it would go, it goes underneath instead.
        const under =
          game.player.x === it.pos.x && game.player.y === it.pos.y - 1;
        marks.push(() => drawMark(g, sheet, mark, X, under ? Y + 37 : Y));
      }
    }

    eachCell((x, y) => {
      if (game.visible[at(x, y)]) return;
      const wall =
        cellAt(game.floor, x, y) === 0 && cellAt(game.floor, x, y + 1) > 0;
      g.fillStyle = 'rgba(11,13,30,.68)';
      g.fillRect(ox + x * 16, oy + y * 16 - (wall ? 4 : 0), 16, wall ? 20 : 16);
    });

    const light = (
      x: number,
      y: number,
      inner: number,
      radius: number,
      from: string,
      to: string
    ) => {
      const X = ox + x * 16 + 8;
      const Y = oy + y * 16 + 4;
      const shade = g.createRadialGradient(X, Y, inner, X, Y, radius);
      shade.addColorStop(0, from);
      shade.addColorStop(1, to);
      g.fillStyle = shade;
      if (inner > 0) g.fillRect(0, 0, w / scale + 1, h / scale + 1);
      else g.fillRect(X - radius, Y - radius, radius * 2, radius * 2);
    };
    const lamp = shown.get('you') ?? game.player;
    light(lamp.x, lamp.y, 40, 190, 'rgba(11,13,30,0)', 'rgba(11,13,30,.66)');
    g.globalCompositeOperation = 'lighter';
    const glow = (x: number, y: number, radius: number, color: string) =>
      light(x, y, 0, radius, color, 'rgba(0,0,0,0)');
    glow(lamp.x, lamp.y, 70, 'rgba(255,196,110,.20)');
    for (const { x, y, kind } of game.floor.props) {
      if (!sees(game, { x, y })) continue;
      if (kind === 'desk') glow(x, y, 22, 'rgba(90,220,205,.22)');
      if (kind === 'rack') glow(x, y, 18, 'rgba(90,230,130,.14)');
      if (kind === 'lift') glow(x, y, 34, 'rgba(255,176,58,.25)');
    }
    for (const it of live)
      if (it.sprite === 'outage')
        glow(
          it.pos.x,
          it.pos.y,
          44 + (calm ? 0 : Math.sin(now / 90) * 3),
          'rgba(255,100,40,.38)'
        );
    g.globalCompositeOperation = 'source-over';
    guide(game, now, calm);
    if (game.phase === 'floor') forecast(game);
    for (const mark of marks) mark();

    if (!calm) {
      bits = bits.filter((it) => now - it.from < BIT_MS);
      for (const it of bits) {
        const t = (now - it.from) / BIT_MS;
        g.globalAlpha = 1 - t;
        g.fillStyle = it.color;
        const ease = 1 - (1 - t) * (1 - t);
        g.fillRect(
          Math.round(ox + it.x + it.dx * ease),
          Math.round(oy + it.y + it.dy * ease),
          2,
          2
        );
      }
      g.globalAlpha = 1;
    }
    // Words are drawn at full resolution, so they stay sharp over the pixels.
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.textAlign = 'center';
    g.lineJoin = 'round';
    floating = floating.filter(
      (it) => now < it.until && it.turn > game.turn - 3
    );
    for (const it of floating) {
      if (now < it.from) continue;
      // Gone from view, so nobody needs to read it.
      const left = (ox + it.pos.x * 16) * scale;
      const top = (oy + it.pos.y * 16) * scale;
      const tile = 16 * scale;
      if (left < -tile || left > w || top < -tile || top > h) continue;
      const t = (now - it.from) / (it.until - it.from);
      const pop = calm ? 1 : 1 + Math.max(0, 0.6 - t * 5);
      const size = Math.round((it.big ? 8 : 6) * scale * pop);
      const rise = calm ? 6 : 4 + t * 10;
      g.font = `700 ${size}px ui-monospace, Menlo, Consolas, monospace`;
      const half = g.measureText(it.text).width / 2 + 6;
      const x = Math.min(
        w - half,
        Math.max(half, (ox + it.pos.x * 16 + 8) * scale)
      );
      const y = Math.max(ratio * 104, (oy + it.pos.y * 16 - 8 - rise) * scale);
      g.globalAlpha = Math.min(1, (1 - t) * 3);
      g.lineWidth = Math.max(3, size / 4);
      g.strokeStyle = DARK;
      g.strokeText(it.text, x, y);
      g.fillStyle = it.color;
      g.fillText(it.text, x, y);
    }
    g.globalAlpha = 1;
    if (now - hurtAt < 160) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = 'rgba(220,50,40,.28)';
      g.fillRect(0, 0, w, h);
    }
  };

  const cellFrom = (clientX: number, clientY: number): Pos => {
    const ratio = window.devicePixelRatio || 1;
    const box = canvas.getBoundingClientRect();
    const x = Math.floor(
      (((clientX - box.left) * ratio) / scale - origin.x) / 16
    );
    const y = Math.floor(
      (((clientY - box.top) * ratio) / scale - origin.y) / 16
    );
    return inside(x, y) ? { x, y } : { x: 0, y: 0 };
  };

  return {
    draw,
    cellFrom,
    onArrow: (clientX, clientY) => {
      const cell = cellFrom(clientX, clientY);
      return (
        arrow !== null &&
        !(latest && taken(latest, cell)) &&
        Math.abs(cell.x - arrow.x) <= 1 &&
        Math.abs(cell.y - arrow.y) <= 1
      );
    },
  };
}
