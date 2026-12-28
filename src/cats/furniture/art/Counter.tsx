import { Fade } from './Fade';

const DOORS = [28, 206];

/**
 * Two doors, two small knobs and a cream top. The pinks match the bookcase and the doors barely show:
 * a dark base, gold knobs and framed doors once pulled the eye away from the cat.
 */
export function CounterArt() {
  return (
    <>
      <defs>
        <Fade id="cats-counter-top" top="#fff8ee" bottom="#f3e3d0" />
        <Fade id="cats-counter-base" top="#ecc4c4" bottom="#dca8aa" />
        <Fade id="cats-counter-door" top="#f0cdcb" bottom="#e4b5b5" />
      </defs>
      <rect
        x={10}
        y={0}
        width={380}
        height={210}
        rx={6}
        fill="url(#cats-counter-base)"
      />
      {DOORS.map((x) => (
        <rect
          key={x}
          x={x}
          y={22}
          width={166}
          height={162}
          rx={6}
          fill="url(#cats-counter-door)"
        />
      ))}
      <circle cx={178} cy={112} r={6} fill="#b9786f" />
      <circle cx={222} cy={112} r={6} fill="#b9786f" />
      <rect
        x={0}
        y={206}
        width={400}
        height={34}
        rx={5}
        fill="url(#cats-counter-top)"
      />
    </>
  );
}
