/**
 * Every line on the floor, in two voices.
 *
 * `text` is the company: smooth, pleased, and unaware that anything is wrong.
 * `kevin` is a private chat: lowercase, blunt, tired, and on your side.
 *
 * The edge is the gap between them. Be sharp about the company, kind to the people in it,
 * and never let Kevin be the joke. He makes them.
 */
import type { Problem } from './game';

/**
 * `rank` decides what the player reads when several things happen in one turn. Only the top line
 * shows Kevin's reply, so anything that teaches a rule must outrank flavor.
 */
export type Line = { text: string; kevin?: string; rank?: Rank };
type Rank = 0 | 1 | 2 | 3 | 4;

export const WELCOME: Line = {
  text: 'Welcome to PreachGive. We are thrilled that you are the preaching team.',
  kevin: 'hi. it used to be 9 people',
};
export const FIRST_HINT: Line = {
  text: 'You are the owner of "Button is slightly blue." Walk into it.',
};
export const GOAL: Line = {
  text: 'Last until your promo packet is due. Then describe all this as impact.',
  rank: 0,
};

export const FIRST_BUG = 'Button is slightly blue';
export const BUG_TITLES = [
  'Sermon plays backwards on Tuesdays',
  'Donate button donates too much',
  'Login works, but only for Greg',
  'Dark mode turns off the screen',
  'App opens the garage',
  'Unsubscribe subscribes your mother',
  'Congregation count is negative',
] as const;
export const MERGED_TITLE = 'Everything Kevin was doing';
export const SYNC = 'Quick sync';
export const FOLLOW_UP = 'Follow-up';
export const THREAD = 'Re: Re: Fridge';

export const newBug = (title: string): Line => ({
  text: `A new bug is seeking an owner: "${title}."`,
});
export const MERGE_HINT = 'push two bugs together and it counts as one';
export const NEW_SYNC: Line = {
  text: 'Someone found 15 minutes on your calendar. Attending creates more.',
  kevin: 'that was your lunch. make someone else go',
  rank: 3,
};
export const NEW_THREAD: Line = {
  text: 'A friendly reminder about the fridge went to all 4,000 of you. Please do not reply.',
  kevin: "don't touch it. i mean the email",
  rank: 3,
};

export const REASSIGNED: Line = {
  text: 'Kevin owns this now. Thank you, Kevin.',
  kevin: 'wait what is it',
  rank: 2,
};
export const KEVIN_ATTENDS: Line = {
  text: 'Kevin will represent you in the meeting.',
  kevin: "i'm in it now. nobody knows who called it",
  rank: 2,
};
export const KEVIN_LOADED = "ok. that's me full";
export const KEVIN_LEAVES: Line = {
  text: 'Kevin is out of office. Everything he was doing is now 1 outage, for efficiency.',
  kevin: 'auto-reply: if this is urgent, it was also urgent in march',
  rank: 4,
};
export const KEVIN_PROMOTED: Line = {
  text: 'Please join us in congratulating Kevin, who is your manager.',
  kevin: 'i opened my laptop and this had already happened',
  rank: 4,
};
export const KEVIN_MANAGER_SAYS = 'got a sec? sorry';
export const KEVIN_BOUNCE: Line = {
  text: 'Kevin sees this as a great opportunity for you.',
  kevin: "i'm not allowed to do things anymore. i asked",
  rank: 3,
};
export const KEVIN_BOUNCE_SAYS = "can't, sorry";
export const KEVIN_SYNC: Line = {
  text: 'Kevin has scheduled time to discuss your bandwidth.',
  kevin: 'the calendar did this by itself. bring a snack',
  rank: 3,
};
export const KEVIN_CLOSED_ONE: Line = {
  text: 'Kevin finished something. Leadership would like to thank leadership.',
  kevin: 'it took 10 minutes. getting access took 2 weeks',
};
export const CHAT_PEER: Line = {
  text: 'You held an informal sync with a peer.',
  kevin: "hi. if anyone asks, we're aligning",
  rank: 0,
};
export const CHAT_MANAGER: Line = {
  text: 'You asked your manager for priorities. Everything is a priority.',
  kevin: "if you drop one, i didn't see it",
  rank: 3,
};

const LAUNCHED: readonly Line[] = [
  {
    text: 'We are excited to launch this to everyone. Known issues are known.',
    kevin: "it'll be back. they always come back bigger",
    rank: 2,
  },
  {
    text: 'Launched ahead of schedule, and ahead of testing.',
    kevin: 'did anyone click on it',
    rank: 2,
  },
];
export const launched = (count: number) =>
  LAUNCHED[(count - 1) % LAUNCHED.length];
export const LAUNCH_RETURNS: Line = {
  text: 'Your launch is back from users, with feedback.',
  kevin: 'the feedback is mostly caps',
  rank: 3,
};
export const SYNC_LAUNCHED: Line = {
  text: 'By popular demand, the meeting now includes the whole company.',
  kevin: 'whose demand',
  rank: 2,
};
export const SYNC_RECURS: Line = {
  text: 'The meeting was a success, so it is weekly now.',
  kevin: 'next time say it went badly',
  rank: 3,
};

export const DUPLICATE: Line = {
  text: 'The number of bugs is down. The size of the bug is up.',
  kevin: 'only the first half goes on the slide',
  rank: 2,
};
export const BLOCKED: Line = {
  text: 'This work is blocked by other work.',
  kevin: 'which is blocked by this. i checked',
  rank: 0,
};
const SLID: readonly Line[] = [
  {
    text: 'This has moved to next quarter.',
    kevin: 'next quarter you is going to be so mad',
    rank: 0,
  },
  {
    text: 'We are being intentional about not doing this.',
    kevin: "so we're not doing it",
    rank: 0,
  },
  {
    text: 'This remains a top priority, later.',
    kevin: 'it was a top priority when i started',
    rank: 0,
  },
  {
    text: 'This has been added to the roadmap.',
    kevin: 'the roadmap is a photo of a whiteboard',
    rank: 0,
  },
];
export const slid = (count: number) => SLID[count % SLID.length];
export const WALL_BUG: Line = {
  text: 'It has hit a wall. Shove it again to fix it yourself.',
  kevin: 'that costs energy. bigger ones cost more',
  rank: 2,
};
export const WALL_SYNC: Line = {
  text: 'The sync has hit a wall. Shove it again to attend.',
  kevin: "don't. you'll come out with 2 more",
  rank: 2,
};
export const PAUSED: Line = {
  text: 'You took a strategic pause.',
  kevin: 'you walked into a wall. same',
  rank: 0,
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

export const SYNC_SPLITS: Line = {
  text: 'The sync ended early and produced 2 follow-ups.',
  kevin: 'one of them is about the other one',
  rank: 3,
};
export const FOLLOW_UP_DONE: Line = {
  text: 'The follow-up aligned on having met.',
  kevin: 'i took notes. the notes are blank',
  rank: 2,
};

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
