import { useMemo } from 'react';
import { roll, type Kit, type Traits } from '../furniture/kit/kit';
import { KitArt } from '../furniture/kit/KitArt';
import { FLOOR } from '../furniture/kit/palette';
import { ALL_KITS, KITS, type KitThing } from '../furniture/kit/kits';
import { PIECES } from '../furniture/pieces';
import { findPlace, FLOOR_DEPTH, type Place } from '../furniture/placing';
import { createRoom, DEFAULT_ROOM_SEED, ROOM_WIDTH, type PlacedFurniture } from '../furniture/room';
import { perspectiveScale } from '../services/CatCoordinateSystem';

const WALL = 480;
const sizeAt = perspectiveScale;
const footAt = (z: number) => WALL + (z / 1200) * FLOOR_DEPTH;
const FURNITURE = [...createRoom(DEFAULT_ROOM_SEED).furniture].sort((a, b) => a.z - b.z);

function Piece({ kind, x, y: lift, z }: PlacedFurniture) {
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
 * A crowd of generated things in the real room, where the game would put them, to judge colour and clutter.
 * `&try=things` in the address places them as that proposal does.
 */
export function RoomView({ kit, seed, count, onPick }: { kit: Kit; seed: number; count: number; onPick: (kit: Kit, traits: Traits) => void }) {
  const crowd = useMemo(() => {
    const crowd: { thing: KitThing; own: Kit; traits: Traits; at: Place | null }[] = [];
    const others = Object.values(KITS).filter((other) => other !== kit);
    for (let i = 0; i < count; i++) {
      // A late game has about four of a thing among all the others.
      const own = i % 3 === 0 ? kit : others[i % others.length];
      const thing = (Object.keys(ALL_KITS) as KitThing[]).find((name) => ALL_KITS[name] === own)!;
      const traits = roll(own, seed * 1000 + i);
      crowd.push({ thing, own, traits, at: findPlace(thing, traits, crowd, seed + i) });
    }
    return crowd.flatMap(({ own, traits, at }) => (at ? [{ own, traits, ...at }] : [])).sort((a, b) => a.z - b.z);
  }, [kit, seed, count]);

  return (
    <svg viewBox={`0 0 ${ROOM_WIDTH} ${WALL + FLOOR_DEPTH}`} className="artlab-room" role="group" aria-label="Generated things in a furnished room">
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
      <rect width={ROOM_WIDTH} height={WALL} fill="url(#artlab-wall)" />
      <rect y={WALL} width={ROOM_WIDTH} height={FLOOR_DEPTH} fill="url(#artlab-floor)" />
      {FURNITURE.map((piece) => (
        <Piece key={piece.kind} {...piece} />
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
      {crowd.map(({ own, traits, x, y = 0, z }, i) => {
        const size = own.scale * sizeAt(z);
        return (
          <g
            key={i}
            role="button"
            tabIndex={0}
            aria-label={own.describe(traits)}
            className="artlab-in-room"
            onClick={() => onPick(own, traits)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onPick(own, traits)}
            transform={`translate(${x - (traits.w / 2) * size} ${footAt(z) - y}) scale(${size} ${-size})`}
          >
            <g className="pale-edge">
              <KitArt shapes={own.draw(traits)} />
            </g>
            <KitArt shapes={own.draw(traits)} />
          </g>
        );
      })}
    </svg>
  );
}
