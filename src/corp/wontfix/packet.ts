/** The promo packet: what you did, and how far you are willing to describe it. */
import { type Game, random } from './game';

export const BAR = 100;
/** 0 plain, 1 polished, 2 visionary. Also how much of Kevin's patience it uses. */
export type Stretch = 0 | 1 | 2;
export type Claim = {
  id: string;
  happened: string;
  worth: number;
  lines: readonly [string, string, string];
};
export type Review = {
  stretch: Stretch;
  accepted: boolean;
  points: number;
  kevin: string;
};
export type Packet = {
  claims: Claim[];
  patience: number;
  opening: string;
  reviews: Review[];
};

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

function allClaims(g: Game): Claim[] {
  const { stats } = g;
  const open = g.problems.length + g.inProd.length;
  const claims: (Claim | false)[] = [
    stats.launched > 0 && {
      id: 'launched',
      happened: `You launched ${count(stats.launched, 'thing')} that did not work.`,
      worth: Math.min(18, 5 * stats.launchedSize),
      lines: [
        `Launched ${count(stats.launched, 'thing')}.`,
        `Put ${count(stats.launched, 'product')} in front of real users.`,
        'Brought preaching to the next billion users.',
      ],
    },
    stats.reassigned > 0 && {
      id: 'reassigned',
      happened: `You shoved ${count(stats.reassigned, 'problem')} into Kevin.`,
      worth: Math.min(24, 7 * stats.reassigned),
      lines: [
        `Asked Kevin for help ${count(stats.reassigned, 'time')}.`,
        `Created ${count(stats.reassigned, 'growth opportunity', 'growth opportunities')} for a peer.`,
        'Pioneered a post-work operating model.',
      ],
    },
    stats.fixed > 0 && {
      id: 'fixed',
      happened: `You fixed ${count(stats.fixed, 'bug')}. Kevin noticed.`,
      worth: Math.min(20, 5 * stats.fixed),
      lines: [
        `Fixed ${count(stats.fixed, 'bug')}.`,
        `Drove ${count(stats.fixed, 'reliability win')} across preaching.`,
        'Ended bugs as a category.',
      ],
    },
    stats.merged > 0 && {
      id: 'merged',
      happened: 'You pushed bugs into each other until there were fewer.',
      worth: Math.min(20, 8 * stats.merged),
      lines: [
        `Marked ${count(stats.merged, 'bug')} as duplicate.`,
        `Cut the bug count by ${stats.merged} with no added headcount.`,
        "Unified the company's bug strategy.",
      ],
    },
    stats.kevinLeft > 0 && {
      id: 'kevin',
      happened: 'Kevin took a vacation. You did not.',
      worth: 14,
      lines: [
        'Covered for Kevin while he was away.',
        'Ran the team at half its headcount.',
        'Mentored a peer into management.',
      ],
    },
    stats.attended > 0 && {
      id: 'attended',
      happened: `You sat through ${count(stats.attended, 'meeting')}.`,
      worth: Math.min(16, 5 * stats.attended),
      lines: [
        `Attended ${count(stats.attended, 'meeting')}.`,
        `Aligned stakeholders ${count(stats.attended, 'time')}.`,
        'Is the meeting.',
      ],
    },
    stats.replied > 0 && {
      id: 'replied',
      happened: `You replied all ${count(stats.replied, 'time')} about a fridge.`,
      worth: Math.min(14, 6 * stats.replied),
      lines: [
        `Sent ${count(stats.replied, 'email')}.`,
        'Drove engagement across 4,000 stakeholders.',
        'Owns the refrigeration space.',
      ],
    },
    open > 0 && {
      id: 'open',
      happened: `You left ${count(open, 'problem')} open.`,
      worth: Math.min(12, 3 * open),
      lines: [
        `Left ${count(open, 'problem')} for next quarter.`,
        `Built a roadmap with ${count(open, 'workstream')}.`,
        'Secured a multi-year pipeline of impact.',
      ],
    },
    {
      id: 'quiet',
      happened: `You walked around for ${count(stats.quiet, 'turn')}.`,
      worth: 6,
      lines: [
        'Walked around.',
        'Maintained alignment across the floor.',
        'Thrives in ambiguity.',
      ],
    },
    {
      id: 'badge',
      happened: 'You were in the building.',
      worth: 4,
      lines: [
        'Was in the building.',
        'Exceeded the 3-day office requirement.',
        'Is the culture.',
      ],
    },
    {
      id: 'lunch',
      happened: 'You had lunch.',
      worth: 3,
      lines: [
        'Had lunch.',
        'Closed lunch ahead of schedule.',
        'Disrupted lunch.',
      ],
    },
  ];
  return claims.filter((it): it is Claim => it !== false);
}

export function openPacket(g: Game): Packet {
  const claims = allClaims(g)
    .sort((a, b) => b.worth - a.worth)
    .slice(0, 3)
    // Biggest last, so spending Kevin's patience early costs something.
    .reverse();
  const goodwill = 4 - Math.floor(g.stats.reassigned / 2) - g.stats.kevinLeft;
  const patience = Math.max(
    1,
    goodwill + (random({ rng: g.rng }) < 0.5 ? 0 : 1)
  );
  const opening =
    goodwill >= 4
      ? "you barely dumped anything on me. i'll sign it"
      : goodwill >= 2
        ? "i'll back you, within reason"
        : 'i like you, but i kept a list';
  return { claims, patience, opening, reviews: [] };
}

const KEVIN_PLAIN = [
  'yep, that happened',
  'true. boring, but true',
  "can't argue with that",
] as const;
const KEVIN_ACCEPTS = [
  "that's one way to say it",
  'wow. ok. signing it',
] as const;
/** What he says when another claim is coming, by how much patience is left. */
const KEVIN_LEFT = [
  "ok, but that's it. i can't stretch any more",
  'ok. i can stretch a little more, not a lot',
  'ok. i have one big one left in me',
] as const;
const KEVIN_OBJECTS: Record<string, string> = {
  launched: 'i answered the emails. there were so many emails',
  reassigned: "i'm the peer. it was just your work",
  fixed: 'greg is the only one who can log in',
  merged: "it's one bug now. it has a heartbeat",
  kevin: 'i was on a beach',
  attended: 'we aligned on having another one',
  replied: 'you told 4,000 people about a yogurt',
  open: 'those are just the bugs',
  quiet: 'you waved at me 9 times',
  badge: 'so was the fridge',
  lunch: 'that was my sandwich',
};

export function submitClaim(packet: Packet, stretch: Stretch): Packet {
  const index = packet.reviews.length;
  const claim = packet.claims[index];
  if (!claim) return packet;
  const accepted = stretch <= packet.patience;
  const patience = accepted ? packet.patience - stretch : 0;
  const more = index < packet.claims.length - 1;
  const accepts =
    stretch === 0
      ? KEVIN_PLAIN[index % KEVIN_PLAIN.length]
      : ((more ? KEVIN_LEFT[patience] : undefined) ??
        KEVIN_ACCEPTS[stretch - 1]);
  const review: Review = {
    stretch,
    accepted,
    points: accepted ? claim.worth * (stretch + 1) : 0,
    kevin: accepted ? accepts : (KEVIN_OBJECTS[claim.id] ?? 'i was there'),
  };
  return { ...packet, patience, reviews: [...packet.reviews, review] };
}

export const total = (packet: Packet) =>
  packet.reviews.reduce((sum, it) => sum + it.points, 0);

export type Verdict = {
  promoted: boolean;
  title: string;
  body: string;
  kevin: string;
};

export function verdict(g: Game, packet: Packet): Verdict {
  if (g.burnedOut) {
    return {
      promoted: false,
      title: 'Not this quarter',
      body: 'The committee admires your boundaries. It would like to see them at the next level.',
      kevin: "good. stay home. it'll all still be broken monday",
    };
  }
  if (total(packet) >= BAR) {
    return {
      promoted: true,
      title: 'Congratulations',
      body: 'You have a new title. Your responsibilities will not change, as you were already doing them.',
      kevin: 'you earned that 2 years ago. dinner is on me',
    };
  }
  return {
    promoted: false,
    title: 'Not this quarter',
    body: 'You are already performing at the next level. Please continue.',
    kevin: "so it's a no, but they're keeping the work. come get coffee",
  };
}
