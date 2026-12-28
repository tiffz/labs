/** Lines about rooms and furniture. The two voices are explained in `copy.ts`. */
import type { Prop, PropKind, RoomKind } from './floor';
import type { Line } from './copyLine';

const ROOM_NAME: Record<RoomKind, string> = {
  team: 'Your team',
  meeting: 'Room: Clarity',
  kitchen: 'Micro-kitchen',
  platform: 'Platform',
  prod: 'Prod',
  lobby: 'Elevators',
  storage: 'Storage',
};
const RENAMED: Partial<Record<RoomKind, string>> = {
  meeting: 'Room: Alignment',
  kitchen: 'Kitchen',
  platform: 'Foundations',
};
export const roomName = (room: RoomKind, round: number) =>
  (round % 2 === 1 && RENAMED[room]) || ROOM_NAME[room];
const ENTER: Record<RoomKind, Line> = {
  team: { text: 'You are back at your desk.', rank: 0 },
  meeting: {
    text: 'You enter Clarity. It is booked until 2031.',
    kevin: 'back out slowly. they can smell an agenda',
    rank: 2,
  },
  kitchen: {
    text: 'You enter the micro-kitchen. An email about it already exists.',
    kevin: 'they took the good snacks. update your resume',
    rank: 2,
  },
  platform: {
    text: 'You enter Platform. Everyone depends on them. Nobody has told them.',
    kevin: 'they have a sign that says days since. just "days since"',
    rank: 2,
  },
  prod: {
    text: 'You enter Prod. Please do not enter Prod.',
    kevin: "is it warm in there. it shouldn't be warm",
    rank: 2,
  },
  lobby: {
    text: 'You found the elevator. It goes up, with approval.',
    kevin: "you need 3. i know. it's an elevator",
    rank: 2,
  },
  storage: {
    text: 'You enter Storage. This is where launches go.',
    kevin: "mine's the third box. it did fine. nobody told anyone",
    rank: 2,
  },
};

const ENTER_AGAIN: Record<RoomKind, Line> = {
  team: { text: 'You are back at your desk.', rank: 0 },
  meeting: {
    text: 'Clarity has been renamed Alignment. The chairs are the same.',
    kevin: 'the booking moved too. still 2031',
    rank: 2,
  },
  kitchen: {
    text: 'The micro-kitchen has been reduced to a kitchen.',
    kevin: 'we lost the micro. morale is down',
    rank: 2,
  },
  platform: {
    text: 'Platform has been renamed Foundations. They found out from you.',
    kevin: "don't tell them which team is Platform now",
    rank: 2,
  },
  prod: {
    text: 'You enter Prod. It has been moved closer, for convenience.',
    kevin: 'whose',
    rank: 2,
  },
  lobby: {
    text: 'You found the elevator. It has a new mission statement.',
    kevin: '"up". they got it down to one word. took a year',
    rank: 2,
  },
  storage: {
    text: 'You enter Storage. Your last floor is in here.',
    kevin: 'hey, my mug',
    rank: 2,
  },
};
export const enter = (room: RoomKind, round: number, have: number) =>
  room === 'lobby' && have >= 3
    ? {
        text: 'The elevator is right there.',
        kevin: 'go go go',
        rank: 2 as const,
      }
    : (round % 2 === 1 ? ENTER_AGAIN : ENTER)[room];

export const liftNeeds = (have: number): Line => ({
  text: `The elevator needs 3 approvals. You have ${have}.`,
  kevin:
    have === 0
      ? 'one of them is a guy named dave. nobody has met dave'
      : 'i used to take the stairs. they put the stairs behind the elevator',
  rank: 3,
});

/** What you get for bumping into the furniture. */
const BUMPS: Record<PropKind, readonly Line[]> = {
  desk: [
    { text: 'A standing desk. It is sitting.' },
    { text: 'A sticky note: "temporary, remove by 2019."' },
    { text: 'Someone left a tab open. It is 340 tabs.' },
    { text: 'A rubber duck. It has been promoted.' },
    {
      text: 'Four monitors and one good idea.',
      kevin: 'i know that guy. it is a really good idea',
    },
    {
      text: 'The code is self-documenting. The document is out of date.',
    },
    {
      text: 'This monitor has shown one spinner since March.',
      kevin: "don't refresh it. it's close",
    },
    { text: 'The desk is unassigned. The backpack on it is not.' },
    {
      text: 'A script named deploy_real_final.sh. It runs everything.',
      kevin: 'shh. it can sense doubt',
    },
  ],
  plant: [
    {
      text: 'A plastic plant. Someone waters it.',
      kevin: 'let them have this',
    },
    { text: 'A real plant. It was not told about the reorg.' },
    {
      text: 'This plant is shared by 3 teams. It is dying.',
      kevin: 'each team thinks another team has it',
    },
    { text: 'This plant has been here longer than the company.' },
  ],
  table: [
    { text: 'The table seats 12. 31 are invited.' },
    { text: 'Two engineers once met here by accident. It became a platform.' },
    { text: 'There is an agenda. It says "agenda."' },
  ],
  board: [
    {
      text: 'The whiteboard says DO NOT ERASE. It is blank.',
      kevin: 'someone followed the wrong half',
    },
  ],
  fridge: [
    {
      text: 'The fridge. Inside is one yogurt and 4,000 opinions.',
      kevin: "the yogurt's mine. don't tell anyone",
    },
  ],
  coffee: [
    {
      text: 'The coffee machine is updating its privacy policy.',
      kevin: 'just hit accept. everyone does',
    },
  ],
  counter: [
    { text: 'A bowl of fruit, for photographs.' },
    {
      text: 'The healthy snacks are at eye level. The good ones are behind them.',
    },
  ],
  rack: [
    {
      text: 'The label says GREG. Nobody knows who Greg is.',
      kevin: 'greg knows',
    },
    { text: 'This server is load-bearing.' },
    { text: 'It hums in a way that costs money.' },
    {
      text: 'A sign: "Do not turn off. We forgot why."',
      kevin: 'we did not forget. we agreed not to say',
    },
  ],
  lift: [],
  box: [
    {
      text: '400 T-shirts for a product that no longer exists.',
      kevin: 'ooh what size',
    },
    { text: 'A box of awards for a launch. The launch is also in the box.' },
    { text: 'Laptops from the last reorg. One is still in a meeting.' },
    { text: 'A banner: WE ARE JUST GETTING STARTED. It is from 2016.' },
  ],
};
export const bump = ({ kind, line }: Prop, count: number): Line => ({
  ...BUMPS[kind][(line + count) % BUMPS[kind].length],
  rank: 0,
});
