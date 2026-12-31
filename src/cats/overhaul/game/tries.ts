const PROPOSALS = ['things', 'rules', 'ending'] as const;
type Proposal = (typeof PROPOSALS)[number];

/**
 * Proposals the owner can look at before they are the game: `/cats/overhaul/?try=things`,
 * `?try=things,rules` for two, and `?try=all`. Without the address nothing changes. `TRY.md` lists them.
 */
const asked = (typeof window === 'undefined' ? '' : (new URLSearchParams(window.location.search).get('try') ?? '')).split(',');
const tried = PROPOSALS.filter((name) => asked.includes('all') || asked.includes(name));

export const isTrying = (name: Proposal): boolean => tried.includes(name);

/** Names this mix, whatever order it was typed in. Empty in today's game. */
export const TRYING = tried.join('+');
