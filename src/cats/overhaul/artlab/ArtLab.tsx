import { useEffect, useMemo, useState } from 'react';
import SkipToMain from '../../../shared/components/SkipToMain';
import { throttledReplaceState } from '../../../shared/utils/urlHistory';
import { roll, type Kit, type Traits } from '../furniture/kit/kit';
import { ALL_KITS } from '../furniture/kit/kits';
import type { Tone } from '../furniture/kit/palette';
import { Builder } from './Builder';
import { RoomView } from './RoomView';
import { faults, sheet, VIEWS, type View } from './sheets';
import { Thing } from './Thing';
import './artlab.css';

const KITS: Record<string, Kit> = Object.fromEntries(Object.values(ALL_KITS).map((kit) => [kit.name, kit]));
const BACKDROPS = {
  floor: 'linear-gradient(#f9e9d6, #f2dac2)',
  wall: 'linear-gradient(#ffd9d0, #feeed2)',
  couch: 'linear-gradient(#df9aa9, #cb8193)',
  rug: '#f4a6cd',
} as const;
type Backdrop = keyof typeof BACKDROPS;
/** Screen pixels per drawing unit, where the cat sits. */
const ZOOMS = { 'close up': 1.6, computer: 1, phone: 0.45 } as const;
type Zoom = keyof typeof ZOOMS;
const COUNTS = [16, 72, 200];

function read() {
  const url = new URLSearchParams(window.location.search);
  const choice = <T extends string>(name: string, from: object, fallback: T) => {
    const value = url.get(name);
    return (value !== null && value in from ? value : fallback) as T;
  };
  const number = (name: string, fallback: number, max = 1000) => {
    const value = Number(url.get(name) ?? NaN);
    return Number.isInteger(value) && value > 0 && value <= max ? value : fallback;
  };
  const kind = choice<string>('kind', KITS, 'box');
  const picks = { ...roll(KITS[kind], 1).picks };
  for (const [name, options] of Object.entries(KITS[kind].options)) picks[name] = choice(name, options, picks[name]);
  const { w, h } = KITS[kind].sizes[picks.size];
  return {
    kind,
    view: choice<View>('view', VIEWS, 'extremes'),
    backdrop: choice<Backdrop>('backdrop', BACKDROPS, 'floor'),
    zoom: choice<Zoom>('zoom', ZOOMS, 'computer'),
    // A seed out of range became 1 without a word, so every sheet showed the same things.
    seed: number('seed', 1, 1e6),
    count: number('count', 72),
    traits: { picks, w: number('w', Math.round((w[0] + w[1]) / 2)), h: number('h', Math.round((h[0] + h[1]) / 2)) },
  };
}

/**
 * Where generated furniture is tested. Open `/cats/?artlab`; nothing in the game links here.
 * Everything on screen is in the address, so a finding can be sent as a link.
 */
export default function ArtLab() {
  const [state, setState] = useState(read);
  const [tone, setTone] = useState<Tone>();
  const { kind, view, backdrop, zoom, seed, count, traits } = state;
  const kit = KITS[kind];
  const set = (change: Partial<typeof state>) => setState((old) => ({ ...old, ...change }));
  const build = (own: Kit, next: Traits) => {
    setTone(undefined);
    set({ kind: own.name, traits: next });
  };

  useEffect(() => {
    const url = new URLSearchParams({ kind, view, backdrop, zoom, seed: `${seed}`, count: `${count}`, ...traits.picks });
    url.set('w', `${Math.round(traits.w)}`);
    url.set('h', `${Math.round(traits.h)}`);
    throttledReplaceState(`${window.location.pathname}?artlab&${url}`);
  }, [kind, view, backdrop, zoom, seed, count, traits]);

  const items = useMemo(() => {
    const all = sheet(kit, view, seed, count).map((item) => ({ ...item, bad: faults(kit, item.traits) }));
    return all.sort((a, b) => b.bad.length - a.bad.length);
  }, [kit, view, seed, count]);
  const failing = items.filter(({ bad }) => bad.length > 0).length;
  const rolls = view === 'random' || view === 'room';

  const menu = <T extends string>(label: string, value: T, options: Record<T, unknown>, pick: (value: T) => void, names?: Record<T, string>) => (
    <label>
      {label}
      <select value={value} onChange={(e) => pick(e.target.value as T)}>
        {(Object.keys(options) as T[]).map((option) => (
          <option key={option} value={option}>
            {names?.[option] ?? option}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="artlab">
      <SkipToMain />
      <header>
        <h1>Art lab</h1>
        {menu('Thing', kind, KITS, (next) => build(KITS[next], roll(KITS[next], 1)))}
        {menu('Show', view, VIEWS, (next) => set({ view: next }), VIEWS)}
        {view !== 'room' && menu('Behind it', backdrop, BACKDROPS, (next) => set({ backdrop: next }))}
        {view !== 'room' && menu('Size', zoom, ZOOMS, (next) => set({ zoom: next }))}
        {rolls &&
          menu('How many', `${count}`, Object.fromEntries([...new Set([...COUNTS, count])].map((n) => [`${n}`, n])), (next) =>
            set({ count: Number(next) })
          )}
        {rolls && (
          <button type="button" onClick={() => set({ seed: (seed % 1000) + 1 })}>
            Roll again
          </button>
        )}
        <p role="status" data-testid="artlab-summary" data-ok={failing === 0}>
          {items.length} shown, {failing === 0 ? 'none break a rule' : `${failing} break a rule`}
        </p>
      </header>
      <main id="main">
        {view === 'room' ? (
          <RoomView kit={kit} seed={seed} count={Math.min(count, 72)} onPick={build} />
        ) : (
          <ul className="artlab-sheet" style={{ background: BACKDROPS[backdrop] }}>
            {items.map(({ traits: own, note, bad }, i) => (
              <li key={i} data-bad={bad.length > 0}>
                <button type="button" aria-label={kit.describe(own)} title={kit.describe(own)} onClick={() => build(kit, own)}>
                  <Thing kit={kit} traits={own} zoom={ZOOMS[zoom]} />
                </button>
                {(note || bad.length > 0) && <span>{bad.length > 0 ? bad.map(({ rule }) => rule).join(', ') : note}</span>}
              </li>
            ))}
          </ul>
        )}
      </main>
      <Builder
        kit={kit}
        traits={traits}
        tone={tone}
        backdrop={BACKDROPS[backdrop]}
        onChange={(next) => set({ traits: next })}
        onTone={setTone}
      />
    </div>
  );
}
