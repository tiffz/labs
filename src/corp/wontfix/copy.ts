/**
 * Every line on the floor, in two voices.
 *
 * `text` is the company: smooth, pleased, and unaware that anything is wrong.
 * `kevin` is a private chat: lowercase, blunt, tired, and on your side.
 *
 * The edge is the gap between them. Be sharp about the company, kind to the people in it,
 * and never let Kevin be the joke. He makes them.
 */
import type { RoomKind } from './floor';
import type { PerkKind, Problem, Stamp } from './game';
import type { Line } from './copyLine';
export { type Line } from './copyLine';
export {
  KEVIN_ATTENDS,
  KEVIN_LEAVES,
  KEVIN_PROMOTED,
  KEVIN_BOUNCE,
  KEVIN_SYNC,
  APPROVER_NAME,
  asks,
  oneMoreThing,
  approvedBy,
  alreadyApproved,
  reassigned,
  KEVIN_FULL,
  kevinClosed,
  chat,
  takenBy,
} from './copyPeople';
export { roomName, enter, liftNeeds, bump } from './copyPlaces';

export const FIRST_BUG = 'Button is slightly blue';
export const BUG_TITLES = [
  'Login works, but only for Greg',
  'Dark mode turns off the screen',
  'App opens the garage',
  'Unsubscribe subscribes your mother',
  'User count is negative',
  'Undo cannot be undone',
  'Search finds only regrets',
  'Logging out logs you in',
  'Works on my machine, which was stolen',
  'Fix from last week needs fixing',
  'Time zones',
  'Cannot reproduce, will not stop happening',
  'Button too fast, users feel judged',
  'Error message says "good luck"',
] as const;
export const MERGED_TITLE = 'Everything Kevin was doing';
export const SYNC = 'Quick sync';
export const FOLLOW_UP = 'Follow-up';
export const THREAD = 'Re: Re: Fridge';

export const newBug = (title: string): Line => ({
  text: `A new bug is seeking an owner: "${title}."`,
});
export const MERGE_HINT = 'push two bugs together and it counts as one';
export const NEW_THREAD: Line = {
  text: 'A friendly reminder about the fridge went to all 4,000 of you. Please do not reply.',
  kevin: "don't touch it. i mean the email",
  rank: 3,
};

export const DUPLICATE: Line = {
  text: 'The number of bugs is down. The size of the bug is up.',
  kevin: 'only the first half goes on the slide',
  rank: 2,
};
export const SYNCS_MERGE: Line = {
  text: 'The two meetings have been combined, to save time. It is an hour now.',
  kevin: 'they were both 15 minutes',
  rank: 2,
};
const SLID: readonly Line[] = [
  {
    text: 'This has moved to next quarter.',
    kevin: 'next quarter you is going to be so mad',
    rank: 0,
  },
  {
    text: 'We are being intentional about not doing this.',
    kevin: 'it has a label now. the label is the work',
    rank: 0,
  },
  {
    text: 'This has been moved to the backlog. The backlog has a backlog.',
    kevin: "i've been to the bottom of it. there's a floppy disk",
    rank: 0,
  },
  {
    text: 'This is now a Q3 goal. Q3 has ended.',
    kevin: 'on time, technically',
    rank: 0,
  },
];
export const slid = (count: number) => SLID[count % SLID.length];
export const WALL_BUG: Line = {
  text: 'It is up against a wall. Shove it again to fix it yourself.',
  kevin: 'that costs energy. bigger ones cost more',
  rank: 2,
};
export const WALL_SYNC: Line = {
  text: 'The sync is up against a wall. Shove it again to attend.',
  kevin: "i wouldn't. meetings have children",
  rank: 2,
};
const FIXED: readonly Line[] = [
  {
    text: 'The bug is gone. No announcement is planned.',
    kevin: 'i noticed. nice one',
    rank: 3,
  },
  {
    text: 'The P1 is resolved. A form will ask you why it existed.',
    kevin: 'put "computers"',
    rank: 3,
  },
  {
    text: 'The outage is over. The review mentions you 14 times.',
    kevin: 'everyone who matters knows you fixed it. so, me',
    rank: 3,
  },
];
export const fixed = (size: number) => FIXED[size - 1];

const SYNC_SPLITS: readonly Line[] = [
  {
    text: 'The sync ended early and produced 2 follow-ups.',
    kevin: 'one of them is about the other one',
    rank: 3,
  },
  {
    text: 'Everyone agreed to agree in 2 smaller meetings.',
    kevin: "i got invited to both. they're at the same time",
    rank: 3,
  },
  {
    text: 'The sync was so productive that there are 2 now.',
    kevin: 'this is how they reproduce',
    rank: 3,
  },
];
export const syncSplits = (count: number) =>
  SYNC_SPLITS[(count - 1) % SYNC_SPLITS.length];

export const REPLIED_ALL: Line = {
  text: 'Your message has reached all 4,000 people.',
  kevin: 'you replied all to ask them to stop replying all',
  rank: 3,
};
export const THREAD_HIT: Line = {
  text: 'The fridge conversation has new stakeholders.',
  kevin: 'someone just replied all with "+1"',
  rank: 3,
};
export const THREAD_DIED: Line = {
  text: 'The fridge conversation has concluded.',
  kevin: 'nobody ever checked the fridge',
  rank: 2,
};

export const grew = (size: number): Line =>
  size === 2
    ? {
        text: 'A bug nobody owned is now a P1. Several people are watching it.',
        kevin: 'watching is free',
      }
    : {
        text: 'The P1 is now an outage. Leadership has joined the call.',
        kevin: "they want an update every 5 minutes on why it's slow",
      };

const HIT_BUG: readonly ((title: string) => Line)[] = [
  (title) => ({
    text: `"${title}" took your afternoon. It is still open.`,
    kevin: "looking at it doesn't count. push it somewhere",
    rank: 2,
  }),
  (title) => ({
    text: `"${title}" has your full attention.`,
    kevin: 'you had plans, huh',
    rank: 2,
  }),
  (title) => ({
    text: `"${title}" would like to revisit your evening.`,
    kevin: 'it knows where you sit',
    rank: 2,
  }),
];
export const hit = (problem: Problem, count: number): Line => {
  if (problem.kind === 'sync') {
    return {
      text: 'Thank you for joining. Your attendance was optional.',
      kevin: 'you could have said no. nobody ever has, but you could',
      rank: 2,
    };
  }
  if (problem.size === 3) {
    return {
      text: 'You have been identified as the expert on this outage.',
      kevin: "you were standing nearest. that's the process",
      rank: 3,
    };
  }
  if (problem.size === 2) {
    return {
      text: `The P1 "${problem.title}" took your whole day.`,
      kevin: 'p1 means everyone agrees you should do it',
      rank: 2,
    };
  }
  return HIT_BUG[count % HIT_BUG.length](problem.title);
};

export const label = (problem: Problem) => {
  if (problem.kind === 'thread') return 'Re: Re:';
  if (problem.kind === 'sync') return problem.size === 2 ? 'Sync' : 'Follow-up';
  return ['Bug', 'P1', 'Outage'][problem.size - 1];
};

export const NEW_OUTAGE: Line = {
  text: 'There is an outage. It has been waiting for someone to notice.',
  kevin: 'congratulations, you noticed',
  rank: 3,
};

/** You pushed it out of sight. What you call that depends on whose room it is in now. */
export const passedOn = (room: RoomKind | undefined, count: number): Line => {
  if (room === 'prod')
    return {
      text: 'We are excited to launch this to everyone. Known issues are known.',
      kevin: "it'll be back. they always come back bigger",
      rank: 3,
    };
  if (room === undefined)
    return {
      text: "It is in the hallway now, which is nobody's.",
      kevin:
        count % 2 === 1
          ? 'it knows the way back'
          : 'facilities will put a cone on it',
      rank: 3,
    };
  return PASSED_ON[(count - 1) % PASSED_ON.length];
};
const PASSED_ON: readonly Line[] = [
  {
    text: "This is another team's problem now.",
    kevin: "it'll be back. they always come back bigger",
    rank: 3,
  },
  {
    text: 'Ownership has been clarified.',
    kevin: 'they have a door too, you know',
    rank: 3,
  },
  {
    text: 'Another team now has an exciting opportunity.',
    kevin: "they're writing back. they also have an opportunity",
    rank: 3,
  },
];
export const comesBack = ({ kind, title }: Problem): Line =>
  kind === 'sync'
    ? {
        text: 'The meeting was a success, so it is weekly now.',
        kevin: 'next time say it went badly',
        rank: 3,
      }
    : {
        text: `"${title}" is on its way back to you, with feedback.`,
        kevin: 'the feedback is mostly caps',
        rank: 3,
      };

const COFFEE: readonly Line[] = [
  {
    text: "You found a coffee. It is somebody's.",
    kevin: 'drink it. they left in may',
    rank: 2,
  },
  {
    text: 'You drank the good coffee. A memo will follow.',
    kevin: 'worth it',
    rank: 2,
  },
  {
    text: 'You had a third coffee. You can hear the lights.',
    kevin: "everyone can hear the lights. we don't talk about it",
    rank: 2,
  },
];
export const coffee = (count: number) => COFFEE[count % COFFEE.length];

/** The run: one button, 5 rounds of feedback. `button` is how it looks while you are working on it. */
export type Task = {
  line: Line;
  ask: string;
  button: { label: string; color: string };
};
export const TASKS: readonly Task[] = [
  {
    ask: 'Make it less blue',
    button: { label: 'Continue', color: '#1f5bff' },
    line: {
      text: 'Your project: make a button less blue. It needs 3 approvals.',
      kevin: 'hi! that bug is also yours. walk into it',
    },
  },
  {
    ask: 'Rename it',
    button: { label: 'Continue', color: '#4a78ea' },
    line: {
      text: 'There has been a reorg. The button also needs a new name now.',
      kevin: "it's the same floor. they moved the walls",
    },
  },
  {
    ask: 'Make it a platform',
    button: { label: 'Proceed (formerly Continue)', color: '#4a78ea' },
    line: {
      text: 'Another reorg! The button is now a platform for buttons.',
      kevin: 'it still just goes to the next page',
    },
  },
  {
    ask: 'Add AI to it',
    button: { label: 'ButtonHub', color: '#5a6bd8' },
    line: {
      text: 'The button is now AI-first. It will decide whether to continue.',
      kevin: 'i asked it to continue. it wrote me a poem',
    },
  },
  {
    ask: 'Make it simple again',
    button: { label: '\u2728 Ask Button', color: '#8a5be0' },
    line: {
      text: 'Users want a simple blue button. This is a new idea, and it is ours.',
      kevin: 'last one. i can feel it. i also felt it last time',
    },
  },
];
export const FINAL_BUTTON = { label: 'Continue', color: '#1f5aff' };

export const PTO_USED: Line = {
  text: 'You took a day off. It was a Saturday.',
  kevin: 'you look great. did you sleep. what was it like',
  rank: 4,
};
export const AI_HELPED: Line = {
  text: 'The AI fixed the bug and, proactively, added another.',
  kevin: 'it says "you are absolutely right" when i ask it to stop',
  rank: 3,
};
export const SHIPPED: Line = {
  text: 'The button has launched. Thank you to everyone who was thanked.',
  kevin: 'we did it. i clicked it. it continued',
};

/** What the tracker would call it. */
export const STAMPS: Record<
  Stamp,
  { text: string; tone: 'good' | 'bad' | 'plain' }
> = {
  reassigned: { text: 'REASSIGNED', tone: 'good' },
  wontfix: { text: "WON'T FIX", tone: 'good' },
  launched: { text: 'LAUNCHED', tone: 'good' },
  later: { text: 'LATER', tone: 'plain' },
  wall: { text: 'BLOCKED', tone: 'plain' },
  duplicate: { text: 'DUPLICATE', tone: 'good' },
  fixed: { text: 'FIXED', tone: 'good' },
  attended: { text: 'ACTION ITEMS', tone: 'bad' },
  replied: { text: 'REPLY ALL', tone: 'bad' },
  approved: { text: 'APPROVED', tone: 'good' },
  more: { text: 'ONE MORE THING', tone: 'bad' },
  muted: { text: 'UNSUBSCRIBED', tone: 'good' },
  returned: { text: 'REOPENED', tone: 'bad' },
  bounced: { text: 'GROWTH AREA', tone: 'bad' },
  left: { text: 'OUT OF OFFICE', tone: 'bad' },
  grew: { text: 'ESCALATED', tone: 'bad' },
  hit: { text: '', tone: 'bad' },
  energy: { text: '', tone: 'good' },
  found: { text: 'A DOCUMENT', tone: 'good' },
};

export const PERKS: Record<PerkKind, { name: string; does: string }> = {
  desk: {
    name: 'Standing desk',
    does: '4 more energy, held forever, like the pose',
  },
  coldbrew: { name: 'Cold brew tap', does: 'Coffee gives twice as much' },
  headphones: {
    name: 'Big headphones',
    does: "Meetings don't notice you until they're close",
  },
  keyboard: {
    name: 'Loud keyboard',
    does: 'P1s and outages cost 1 less to fix',
  },
  filters: {
    name: 'Email filters',
    does: 'Walk into a reply-all email and it dies',
  },
  delegation: {
    name: 'Delegation training',
    does: 'Kevin can own 2 things at once',
  },
  pto: {
    name: 'Unlimited time off',
    does: 'Survive running out of energy, 1 time',
  },
  cousin: {
    name: 'A cousin in Legal',
    does: 'The hardest person on each floor just says yes',
  },
  roadmap: { name: 'A roadmap', does: 'Whatever you shove stays put longer' },
  ai: {
    name: '10x AI',
    does: 'Fixing bugs is free. Every second fix adds a bug',
  },
};

const times = (count: number) => (count === 1 ? '1 time' : `${count} times`);
type Ended = {
  phase: string;
  reorgs: number;
  turn: number;
  costBy: string;
  stats: {
    passedOn: number;
    fixed: number;
    attended: number;
    reassigned: number;
  };
};
export function ending(game: Ended): {
  title: string;
  body: string;
  action: string;
} {
  const { fixed: closed, passedOn, reassigned: given } = game.stats;
  const moved = passedOn + given;
  if (game.phase === 'shipped')
    return {
      title: 'It shipped',
      body: `The button is blue. It took ${game.turn} days, 15 approvals, and 4 reorgs. Kevin noticed.`,
      action: 'Next quarter',
    };
  if (game.phase === 'lift')
    return {
      title: 'Approved',
      body: 'Going up. Take one thing with you.',
      action: '',
    };
  const record =
    closed + moved === 0
      ? ''
      : ` You fixed ${closed} and made it someone else's problem ${times(moved)}.`;
  return {
    title: 'You went home',
    body: `The last straw was ${game.costBy}.${record}`,
    action: 'Come back Monday',
  };
}
export const WENT_HOME: Line = {
  text: 'You left at a reasonable hour. This has been noted.',
  kevin: "good. it'll all still be broken monday",
};

export const NEW_SYNC: Line = {
  text: 'Someone found 15 minutes on your calendar.',
  kevin: 'that was your lunch. make someone else go',
  rank: 3,
};
export const FIND_PEOPLE: Line = {
  text: 'Approvers have a question mark over them. It is not about you.',
  kevin: "follow the yellow arrow. they're nice, they're just busy",
  rank: 1,
};
export const FOLLOW_UP_DONE: Line = {
  text: 'The follow-up confirmed that the sync took place.',
  kevin: 'i took notes. the notes are blank',
  rank: 2,
};
export const PAUSED: Line = {
  text: 'The wall has heard your concerns.',
  kevin: 'walking into a wall skips a turn. i do it all day',
  rank: 0,
};
export const LIFT_OPENS: Line = {
  text: 'The elevator opens.',
  kevin: 'wait. it works?',
};

export const DOCUMENTS = [
  'PRFAQ-TLDR v7 FINAL (2)',
  'Untitled document 48',
  'Strategy (OLD) (USE THIS ONE)',
  'Copy of Copy of Vision',
  'Q3 Learnings (blank)',
] as const;
export const foundDocument = (title: string): Line => ({
  text: `You found "${title}." You do not know what it does.`,
  kevin: 'nobody does. somebody will want it though. hang on to it',
  rank: 3,
});

const PRESSED: readonly Line[] = [
  {
    text: 'You pressed the button. It continued.',
    kevin: "it works! it's just too blue. ok, back to the bugs",
  },
  {
    text: 'You pressed the button. 4 million people do this every day.',
    kevin: 'none of them have ever mentioned the blue',
  },
  {
    text: 'You pressed the button. A dashboard moved.',
    kevin: 'you just made our whole quarter',
  },
];
export const pressed = (count: number) => PRESSED[count % PRESSED.length];

export const FEEDBACK = 'Quick feedback';
export const FILTERED: Line = {
  text: 'You unsubscribed. We are sorry to see you go to your desk.',
  kevin: 'teach me',
  rank: 1,
};

const WALLS = [
  'The wall is aligned.',
  'The wall has another wall at 3.',
  'The wall has no further questions.',
];
export const wall = (count: number): Line => ({
  text: WALLS[count % WALLS.length],
  rank: 0,
});
export const SPARE_COFFEE: Line = {
  text: 'There is coffee here. You are full of energy, so you leave it for later.',
  kevin: 'who ARE you',
  rank: 1,
};
export const SPARE_DOC: Line = {
  text: 'Another document. You are already carrying one.',
  kevin: 'one is plenty. two is a strategy',
  rank: 1,
};
