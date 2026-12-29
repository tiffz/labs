/** The floor in words, for anyone who cannot see the picture. */
import * as copy from './copy';
import { at, cellAt, isOpen, type Pos, roomAt, WIDTH } from './floor';
import { goal, wayTo, type Dir, distance, type Game, sees, STEP } from './game';

const WORD: Record<Dir, string> = {
  up: 'up',
  down: 'down',
  left: 'left',
  right: 'right',
};

function where(from: Pos, to: Pos): string {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const parts = [
    y && `${Math.abs(y)} ${y < 0 ? 'up' : 'down'}`,
    x && `${Math.abs(x)} ${x < 0 ? 'left' : 'right'}`,
  ];
  return parts.filter(Boolean).join(', ');
}

export const placeName = (game: Game) => {
  const room = roomAt(game.floor, game.player);
  return room ? copy.roomName(room.kind, game.reorgs) : 'Hallway';
};

export function describe(game: Game): string {
  const { player, floor, kevin } = game;
  const things: { name: string; pos: Pos }[] = [
    ...game.problems.map((it) => ({
      name: copy.label(it) + (it.ready ? ' about to hit you' : ''),
      pos: it.pos,
    })),
    ...game.approvers.map((it) => ({
      name: `${copy.APPROVER_NAME[it.kind]}, ${it.approved ? 'approved' : 'has not approved'}`,
      pos: it.pos,
    })),
    ...game.items.map((it) => ({
      name: it.kind === 'coffee' ? 'Coffee' : 'Document',
      pos: it.pos,
    })),
    ...(kevin.status === 'leave' ? [] : [{ name: 'Kevin', pos: kevin.pos }]),
    ...floor.props
      .filter((it) => it.kind === 'lift')
      .map((pos) => ({ name: 'Elevator', pos })),
  ].filter(({ pos }) => sees(game, pos));
  // Doorways are how you leave, so they matter as much as anything in the room.
  game.visible.forEach((v, i) => {
    if (!v || floor.cells[i] !== 2) return;
    const x = i % WIDTH;
    things.push({ name: 'Doorway', pos: { x, y: (i - x) / WIDTH } });
  });
  things.sort((a, b) => distance(a.pos, player) - distance(b.pos, player));
  const open = (Object.keys(STEP) as Dir[]).filter((dir) =>
    isOpen(floor, player.x + STEP[dir].x, player.y + STEP[dir].y)
  );
  const near = things.filter(
    ({ pos }) =>
      at(pos.x, pos.y) !== at(player.x, player.y) &&
      cellAt(floor, pos.x, pos.y) >= 0
  );
  const to = goal(game);
  const next = to && wayTo(game, to)[0];
  const way = next ? ` The way on is ${where(player, next)}.` : '';
  return `You are in ${placeName(game)}.${way} You can go ${open.map((d) => WORD[d]).join(', ')}. ${near
    .map(({ name, pos }) => `${name}: ${where(player, pos)}.`)
    .join(' ')}`;
}
