/**
 * Proposals the owner can look at before they are the game: `/cats/overhaul/?try=things`, or
 * `?try=things,other` for two. Without the address nothing changes. `TRY.md` lists them.
 */
const names = new Set(
  (typeof window === 'undefined' ? '' : (new URLSearchParams(window.location.search).get('try') ?? '')).split(',')
);

export const isTrying = (name: 'things'): boolean => names.has(name);
