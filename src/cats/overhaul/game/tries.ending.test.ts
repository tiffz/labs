// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The game as it loads at an address. */
async function open(address: string) {
  window.history.replaceState(null, '', address);
  vi.resetModules();
  const [save, last, progress] = await Promise.all([
    import('./save'),
    import('./lastForm'),
    import('../story/progress'),
  ]);
  return { ...save, ...last, ...progress };
}

const TODAY = '/cats/overhaul/';
const PROPOSAL = '/cats/overhaul/?try=ending';
const LAST_FORM = '/cats/overhaul/?try=ending&from=last-form';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('the last beat of the ending (?try=ending)', () => {
  it('is the same ending as ever without the address', async () => {
    const game = await open(TODAY);
    const before = game.lastForm();
    const { story } = game.finish(before);
    expect(story).toEqual({
      ...before.story,
      open: null,
      finished: true,
      said: before.story.said + 2,
      log: [...before.story.log, 'all of it, since day one.', 'the cat is still here.'],
    });
    expect(game.isSittingDown(game.finish(before))).toBe(false);
    expect(game.SAVE_KEY).toBe('cats:save:v1');
    expect(game.isFromLastForm).toBe(false);
    // The start address does nothing by itself.
    expect((await open('/cats/overhaul/?from=last-form')).SAVE_KEY).toBe('cats:save:v1');
  });

  it('says nothing when you sit down, and one line once the cat has come', async () => {
    const game = await open(PROPOSAL);
    const before = game.lastForm();
    const sat = game.finish(before);
    expect(sat.story).toMatchObject({ open: null, finished: true, said: before.story.said });
    expect(game.isSittingDown(sat)).toBe(true);
    const stayed = game.catStayed(sat);
    expect(stayed.story.log).toEqual([...before.story.log, 'the cat is still here.']);
    expect(game.isSittingDown(stayed)).toBe(false);
    // Once.
    expect(game.catStayed(stayed)).toBe(stayed);
  });

  it('keeps your place through a reload, and today\'s game opens the same save', async () => {
    const game = await open(PROPOSAL);
    game.saveGame(game.finish(game.lastForm()));
    expect(game.isSittingDown((await open(PROPOSAL)).loadGame()!)).toBe(true);
    expect((await open(TODAY)).loadGame()!.story.finished).toBe(true);
  });

  it('shows a game that ended before the proposal as it was', async () => {
    const today = await open(TODAY);
    today.saveGame(today.finish(today.lastForm()));
    const game = await open(PROPOSAL);
    expect(game.isSittingDown(game.loadGame()!)).toBe(false);
  });

  it('starts at the last form, on a save of its own', async () => {
    localStorage.setItem('cats:save:v1', 'yours');
    const game = await open(LAST_FORM);
    expect(game.loadStart()!.story).toMatchObject({ open: 'ending', finished: false });
    const sat = game.finish(game.loadStart()!);
    game.saveGame(sat);
    // A reload keeps your place, and what you did afterwards.
    expect(game.isSittingDown((await open(LAST_FORM)).loadStart()!)).toBe(true);
    game.saveGame(game.catStayed(sat));
    expect((await open(LAST_FORM)).loadStart()!.story).toMatchObject({ open: null, finished: true });
    // A new tab starts at the form.
    sessionStorage.clear();
    expect((await open(LAST_FORM)).loadStart()!.story.open).toBe('ending');
    expect(localStorage.getItem('cats:save:v1')).toBe('yours');
  });
});
