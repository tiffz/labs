/** Lines about Kevin and the approvers. The two voices are explained in `copy.ts`. */
import type { ApproverKind, Want } from './game';
import type { Line } from './copyLine';

export const KEVIN_ATTENDS: Line = {
  text: 'Kevin will represent you in the meeting.',
  kevin: "i'm in it now. nobody knows who called it",
  rank: 2,
};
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
export const KEVIN_BOUNCE: Line = {
  text: 'Kevin sees this as a great opportunity for you.',
  kevin: "i'm not allowed to do things anymore. i asked",
  rank: 3,
};
export const KEVIN_SYNC: Line = {
  text: 'Kevin has scheduled time to discuss your bandwidth.',
  kevin: 'the calendar did this by itself. bring a snack',
  rank: 3,
};

export const APPROVER_NAME: Record<ApproverKind, string> = {
  design: 'Design',
  legal: 'Legal',
  data: 'Data',
  oncall: 'On-call',
  dave: 'Dave',
};
const ASKS: Record<Want, { text: (who: string) => string; kevin: string }> = {
  clean: {
    text: (who) => `${who} will approve once nothing in this room is broken.`,
    kevin: 'push it out the door. "in this room" is doing a lot of work there',
  },
  meeting: {
    text: (who) => `${who} can only decide in a meeting.`,
    kevin: 'so bring one. following you is their whole thing',
  },
  doc: {
    text: (who) => `${who} would love to approve. ${who} needs a document.`,
    kevin: 'any document. seriously. nobody has ever opened one',
  },
  prod: {
    text: (who) => `${who} will approve when Prod is quiet.`,
    kevin: "it doesn't have to be fixed. it has to be somewhere else",
  },
};
export const asks = (who: ApproverKind, want: Want): Line => ({
  text: ASKS[want].text(APPROVER_NAME[who]),
  kevin: ASKS[want].kevin,
  rank: 3,
});
const MORE: Record<Want, string> = {
  clean: 'Could nothing in this room be broken?',
  meeting: 'Could we discuss it in a meeting?',
  doc: 'Could they see a document?',
  prod: 'Could Prod be quiet?',
};
export const oneMoreThing = (who: ApproverKind, want: Want): Line => ({
  text: `${APPROVER_NAME[who]} loves it. One more thing. ${MORE[want]}`,
  kevin: "it's never the last thing. it's a law, like gravity",
  rank: 4,
});
const APPROVES: Record<ApproverKind, Line> = {
  design: {
    text: 'Design approves. The new blue is called Blue.',
    kevin: "that's what the old one was called",
    rank: 4,
  },
  legal: {
    text: 'Legal approves the button, in writing, in this jurisdiction.',
    kevin: "don't press it in ohio",
    rank: 4,
  },
  data: {
    text: 'Data approves. They have named a chart after you.',
    kevin: "it's not going up",
    rank: 4,
  },
  oncall: {
    text: 'On-call approves. They have asked for one night of sleep.',
    kevin: 'let them have it',
    rank: 4,
  },
  dave: {
    text: 'Dave approves. Dave would have approved in January.',
    kevin: 'nobody asked dave?',
    rank: 4,
  },
};
export const approvedBy = (
  who: ApproverKind,
  count: number,
  round: number,
  had?: Want
): Line =>
  finish(
    count,
    round,
    had === 'doc'
      ? {
          ...LUNCH_MENU,
          text: `${APPROVER_NAME[who]} approves. ${LUNCH_MENU.text}`,
        }
      : round % 2 === 1
        ? APPROVES_AGAIN[who]
        : APPROVES[who]
  );
const LUNCH_MENU: Line = {
  text: 'The document was compelling.',
  kevin: 'it was a lunch menu',
  rank: 4,
};
const finish = (count: number, round: number, line: Line): Line =>
  count >= 3
    ? {
        text: `${line.text} That is all 3!`,
        kevin: WORD_GOT_OUT[round % WORD_GOT_OUT.length],
        rank: 4,
      }
    : line;
const WORD_GOT_OUT = [
  'word got out. everyone has feedback now. follow the lights. RUN',
  'someone replied "quick question". GO',
  'they want to loop in finance. GO GO GO',
  "a vp said the word 'purple'. RUN",
  "last one. don't make eye contact. RUN",
];
const APPROVES_AGAIN: Record<ApproverKind, Line> = {
  design: {
    text: 'Design approves. They would like it noted that they cried.',
    kevin: 'good crying. i think',
    rank: 4,
  },
  legal: {
    text: 'Legal approves. The approval is 40 pages.',
    kevin: 'page 31 is just the word "no" crossed out',
    rank: 4,
  },
  data: {
    text: 'Data approves. The change is statistically significant to Data.',
    kevin: 'sample size was me',
    rank: 4,
  },
  oncall: {
    text: 'On-call approves, from under a desk.',
    kevin: 'that desk is booked until 4',
    rank: 4,
  },
  dave: {
    text: 'Dave approves. Dave asks how you are.',
    kevin: 'that was a real question. you can answer it',
    rank: 4,
  },
};
export const alreadyApproved = (who: ApproverKind, count: number): Line =>
  [
    {
      text: `${APPROVER_NAME[who]} asks what they approved.`,
      kevin: "don't tell them. walk away. smile",
      rank: 2 as const,
    },
    {
      text: `${APPROVER_NAME[who]} already approved. Asking again would restart it.`,
      kevin: 'i did that once. lost a whole spring',
      rank: 2 as const,
    },
  ][count % 2];

export const reassigned = (count: number): Line =>
  REASSIGNED[(count - 1) % REASSIGNED.length];
const REASSIGNED: readonly Line[] = [
  {
    text: 'Kevin owns this now. Thank you, Kevin.',
    kevin: 'wait what is it',
    rank: 2,
  },
  { text: 'Kevin has stepped up.', kevin: 'i was standing still', rank: 2 },
  {
    text: 'Kevin is the right person for this.',
    kevin: 'i was the nearest person for this',
    rank: 2,
  },
  {
    text: 'Kevin was excited to take this on.',
    kevin: 'define excited',
    rank: 2,
  },
];
export const KEVIN_FULL: Line = {
  text: 'Kevin has identified the right owner. It is you.',
  kevin: "i'm still on the last one! one more and i'm using my vacation days",
  rank: 3,
};
const KEVIN_CLOSED: readonly Line[] = [
  {
    text: 'Kevin finished something. Leadership would like to thank leadership.',
    kevin: "they thanked each other. i was cc'd",
    rank: 1,
  },
  {
    text: 'Kevin closed one for you.',
    kevin: 'it took 10 minutes. getting access took 2 weeks',
    rank: 1,
  },
  {
    text: 'Kevin fixed it by turning it off.',
    kevin: "nobody's noticed. it's been off since lunch",
    rank: 1,
  },
  {
    text: 'Kevin fixed it. A dashboard has turned green.',
    kevin: 'the dashboard is a picture',
    rank: 1,
  },
];
export const kevinClosed = (count: number) =>
  KEVIN_CLOSED[count % KEVIN_CLOSED.length];

const CHATS: readonly Line[] = [
  {
    text: 'You and Kevin have met. Notes will follow.',
    kevin: 'there are no notes',
    rank: 0,
  },
  {
    text: 'You and Kevin blocked a hallway. It was logged as mentoring.',
    kevin: "i have a dog now. that's my context",
    rank: 0,
  },
  {
    text: 'You and Kevin discussed the button.',
    kevin: 'honestly i liked the first blue',
    rank: 0,
  },
  {
    text: 'You and Kevin stood near each other, productively.',
    kevin: 'this is the best part of my day',
    rank: 0,
  },
  {
    text: 'You and Kevin blocked a hallway. It was logged as mentoring.',
    kevin: 'which one of us was the mentor',
    rank: 0,
  },
];
const MANAGER_CHATS: readonly Line[] = [
  {
    text: 'You asked your manager for priorities. Everything is a priority.',
    kevin: "if you drop one, i didn't see it",
    rank: 3,
  },
  {
    text: 'Your manager values your honesty, in general.',
    kevin: "i have a 1:1 with myself later. it's going to be tense",
    rank: 1,
  },
  {
    text: 'Your manager is your advocate.',
    kevin: 'i said your name in a room. i think it went ok',
    rank: 1,
  },
];
export const chat = (
  kevin: { status: string; load: number },
  count: number
): Line => {
  if (kevin.status === 'manager')
    return MANAGER_CHATS[count % MANAGER_CHATS.length];
  if (kevin.load > 0)
    return {
      text: 'Kevin is heads down.',
      kevin: 'hang on. this one says "works as intended"',
      rank: 0,
    };
  return CHATS[count % CHATS.length];
};

const TAKEN: Record<ApproverKind, string> = {
  design: 'Design owns this now. They have questions about its corners.',
  legal: 'Legal owns this now. It has been advised not to comment.',
  data: 'Data owns this now. It is an outlier.',
  oncall: 'On-call owns this now. They did not look up.',
  dave: 'Dave owns this now. Dave says no problem.',
};
export const takenBy = (who: ApproverKind): Line => ({
  text: TAKEN[who],
  kevin: "see, this is why people don't approve things",
  rank: 3,
});
