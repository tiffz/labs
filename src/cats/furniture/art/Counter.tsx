import { Fade } from './Fade';

/** Kitchen counter with two cabinet doors. */
export function CounterArt() {
  return (
    <>
      <defs>
        <Fade id="cats-counter-top" top="#fffaf2" bottom="#efdfcd" />
        <Fade id="cats-counter-base" top="#d7a3a3" bottom="#c2827b" />
        <Fade id="cats-counter-door" top="#edc2c2" bottom="#dba9a9" />
      </defs>
      <rect x={24} y={0} width={352} height={24} fill="#8a5650" />
      <rect
        x={10}
        y={16}
        width={380}
        height={196}
        rx={6}
        fill="url(#cats-counter-base)"
      />
      <rect
        x={24}
        y={34}
        width={170}
        height={150}
        rx={6}
        fill="url(#cats-counter-door)"
      />
      <rect
        x={206}
        y={34}
        width={170}
        height={150}
        rx={6}
        fill="url(#cats-counter-door)"
      />
      <circle cx={176} cy={146} r={7} fill="#c9953a" />
      <circle cx={224} cy={146} r={7} fill="#c9953a" />
      <rect
        x={10}
        y={196}
        width={380}
        height={12}
        fill="#7d3f3a"
        opacity={0.18}
      />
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
