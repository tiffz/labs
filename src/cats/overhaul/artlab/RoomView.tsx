import { useMemo } from 'react';
import { BOWLS } from '../furniture/kit/bowls';
import { BOXES } from '../furniture/kit/boxes';
import { roll, type Kit, type Traits } from '../furniture/kit/kit';
import { KitArt } from '../furniture/kit/KitArt';
import { FLOOR } from '../furniture/kit/palette';
import { PIECES, type FurnitureKind } from '../furniture/pieces';
import { createRng } from '../furniture/rng';

const WIDTH = 1400;
const WALL = 480;
const DEPTH = 320;
const sizeAt = (z: number) => 0.4 + (1.5 * z) / 1200;
const footAt = (z: number) => WALL + (z / 1200) * DEPTH;

const FURNITURE: [FurnitureKind, number, number, number?][] = [
  ['window', 230, 0, 210],
  ['couch', 230, 260],
  ['bookshelf', 1020, 20],
  ['counter', 1240, 60],
  ['rug', 682, 710],
  ['scratching post', 1020, 560],
  ['cat bed', 982, 907],
];

function Piece({ kind, x, z, lift = 0 }: { kind: FurnitureKind; x: number; z: number; lift?: number }) {
  const { Art, bounds, scale } = PIECES[kind];
  const size = scale * sizeAt(z);
  const y = footAt(z) - lift + (kind === 'rug' ? ((bounds.top - bounds.bottom) * size) / 2 : 0);
  return (
    <g transform={`translate(${x - ((bounds.left + bounds.right) / 2) * size} ${y}) scale(${size} ${-size})`}>
      <Art />
    </g>
  );
}

/**
 * A crowd of generated things among the real furniture, to judge colour and clutter. The spots are
 * random; the game will place things with more care.
 */
export function RoomView({ kit, seed, count, onPick }: { kit: Kit; seed: number; count: number; onPick: (kit: Kit, traits: Traits) => void }) {
  const crowd = useMemo(() => {
    const rng = createRng(seed + 77);
    return Array.from({ length: count }, (_, i) => {
      const own = i % 6 === 5 ? (kit === BOXES ? BOWLS : BOXES) : kit;
      const traits = roll(own, seed * 1000 + i);
      const z = 360 + 800 * ((i * 0.618 + rng.float(0, 0.2)) % 1);
      const half = 190 + traits.w * own.scale * sizeAt(z) * 0.5;
      const side = i % 2 ? 1 : -1;
      const x = 682 + side * (z > 960 ? rng.float(40, 640) : rng.float(half, 660));
      return { own, traits, x, z };
    }).sort((a, b) => a.z - b.z);
  }, [kit, seed, count]);

  return (
    <svg viewBox={`0 0 ${WIDTH} ${WALL + DEPTH}`} className="artlab-room" role="group" aria-label="Generated things in a furnished room">
      <defs>
        <linearGradient id="artlab-wall" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#ffd9d0" />
          <stop offset="1" stopColor="#feeed2" />
        </linearGradient>
        <linearGradient id="artlab-floor" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={FLOOR[0]} />
          <stop offset="1" stopColor={FLOOR[1]} />
        </linearGradient>
      </defs>
      <rect width={WIDTH} height={WALL} fill="url(#artlab-wall)" />
      <rect y={WALL} width={WIDTH} height={DEPTH} fill="url(#artlab-floor)" />
      {FURNITURE.map(([kind, x, z, lift]) => (
        <Piece key={kind} kind={kind} x={x} z={z} lift={lift} />
      ))}
      <g transform="translate(482 330) scale(2)" fill="#212121">
        <path d="M30 100C-20 185 220 185 170 100C158 80 42 80 30 100Z" />
        <path d="M30 100C20 40 180 40 170 100C170 120 30 120 30 100Z" />
        <path d="M50 70L60 45L80 70ZM150 70L140 45L120 70Z" />
        <circle cx="76" cy="88" r="13" fill="#fff" />
        <circle cx="124" cy="88" r="13" fill="#fff" />
        <circle cx="78" cy="86" r="6" />
        <circle cx="126" cy="86" r="6" />
      </g>
      {crowd.map(({ own, traits, x, z }, i) => {
        const size = own.scale * sizeAt(own.hangs ? 0 : z);
        return (
          <g
            key={i}
            role="button"
            tabIndex={0}
            aria-label={own.describe(traits)}
            className="artlab-in-room"
            onClick={() => onPick(own, traits)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onPick(own, traits)}
            transform={`translate(${x - (traits.w / 2) * size} ${own.hangs ? WALL - z / 5 : footAt(z)}) scale(${size} ${-size})`}
          >
            <KitArt shapes={own.draw(traits)} />
          </g>
        );
      })}
    </svg>
  );
}
