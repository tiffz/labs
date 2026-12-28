/** The floor in words, for people who cannot see the board. */
import { label } from './copy';
import { type Game, type Pos, PROD } from './game';

const spot = ({ x, y }: Pos) => `row ${y + 1}, column ${x + 1}`;

const beside = (you: Pos, it: Pos): string | undefined => {
  if (Math.abs(you.x - it.x) + Math.abs(you.y - it.y) !== 1) return undefined;
  if (it.x !== you.x) return it.x > you.x ? 'right' : 'left';
  return it.y > you.y ? 'below' : 'above';
};

const pieces = ({ kevin, problems }: Game) => [
  ...problems.map((it) => ({ name: label(it), pos: it.pos })),
  ...(kevin.status === 'leave' ? [] : [{ name: 'Kevin', pos: kevin.pos }]),
];

export const describeBoard = (g: Game) =>
  [
    `The office floor, 7 by 7. You: ${spot(g.player)}`,
    ...pieces(g).map(({ name, pos }) => `${name}: ${spot(pos)}`),
    `Prod: ${spot(PROD)}`,
  ].join('. ');

export const describeTurn = (g: Game) => {
  const near = pieces(g).flatMap(({ name, pos }) => {
    const side = beside(g.player, pos);
    return side ? [`${name} ${side}`] : [];
  });
  return `${near.length > 0 ? near.join(', ') : 'Nothing next to you'}. ${g.energy} energy.`;
};
