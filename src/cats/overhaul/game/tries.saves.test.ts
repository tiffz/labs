// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

/** The game as it loads at an address. */
async function open(address: string) {
  window.history.replaceState(null, '', `/cats/overhaul/${address}`);
  vi.resetModules();
  const [save, last, items, start] = await Promise.all([
    import('./save'),
    import('./lastForm'),
    import('./items'),
    import('./newGame'),
  ]);
  return { ...save, ...last, ...items, ...start };
}
type Game = Awaited<ReturnType<typeof open>>;

/** Opens the game, buys a few things and leaves. */
async function visit(address: string) {
  const game = await open(address);
  const start = game.loadStart() ?? game.newGame();
  let now = { ...start, love: start.love + 7, treats: 1e9 };
  for (let i = 0; i < 4; i++) for (const thing of ['cardboard_box', 'ceramic_bowl', 'cat_tree']) now = game.buy(now, thing, i);
  game.saveGame(now);
  return { game, start, now };
}

const today = () => localStorage.getItem('cats:save:v1');
const things = (state: ReturnType<Game['newGame']>) => Object.values(state.thingQuantities).reduce((a, b) => a + b, 0);

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  await visit('');
});

const FROM_YOURS = ['?try=things', '?try=ending', '?try=things,ending'];
const FROM_NOTHING = ['?try=rules', '?try=things,rules', '?try=rules,ending', '?try=all'];
const LAST_FORM = ['?try=ending&from=last-form', '?try=all&from=last-form'];

it.each([...FROM_YOURS, ...FROM_NOTHING, ...LAST_FORM])('%s never touches the save of today\'s game', async (address) => {
  const before = today();
  await visit(address);
  await visit(address);
  expect(today()).toBe(before);
  // Nor does a save that will not load.
  localStorage.setItem('cats:save:v1', '{');
  await visit(address);
  expect(today()).toBe('{');
});

it.each(FROM_YOURS)('%s starts with a copy of your game, once', async (address) => {
  const yours = (await open('')).loadGame()!;
  const { start, now } = await visit(address);
  expect(start).toMatchObject({ love: yours.love, thingQuantities: yours.thingQuantities });
  expect((await open(address)).loadGame()!.love).toBe(now.love);
});

it.each(FROM_NOTHING)('%s starts a new game, and keeps it', async (address) => {
  const { start, now } = await visit(address);
  expect(things(start)).toBe(0);
  expect((await open(address)).loadGame()!.love).toBe(now.love);
});

it('gives every mix a save of its own, however you type it', async () => {
  const keyAt = async (address: string) => (await open(address)).SAVE_KEY;
  const keys = await [...FROM_YOURS, ...FROM_NOTHING, '', ...LAST_FORM].reduce<Promise<string[]>>(
    async (done, address) => [...(await done), await keyAt(address)],
    Promise.resolve([])
  );
  expect(new Set(keys).size).toBe(keys.length);
  expect(await keyAt('?try=ending,rules,things')).toBe(await keyAt('?try=all'));
  // An address with a mistake in it is today's game.
  expect(await keyAt('?try=nothing')).toBe('cats:save:v1');
});
