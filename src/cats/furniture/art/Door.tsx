import { Fade } from './Fade';

/** The darkest wood in the room. */
export function DoorArt() {
  return (
    <>
      <defs>
        <Fade id="cats-door-frame" top="#9a5a36" bottom="#7a4426" />
        <Fade id="cats-door" top="#cd8a48" bottom="#a35a2e" />
      </defs>
      <path
        d="M0 0 V564 Q0 570 6 570 H234 Q240 570 240 564 V0 Z"
        fill="url(#cats-door-frame)"
      />
      <rect
        x={12}
        y={0}
        width={216}
        height={558}
        rx={3}
        fill="url(#cats-door)"
      />
      {[40, 284].map((y) => (
        <rect
          key={y}
          x={42}
          y={y}
          width={156}
          height={y === 40 ? 190 : 236}
          rx={6}
          fill="#8b4513"
          opacity={0.3}
        />
      ))}
      <circle cx={208} cy={257} r={11} fill="#f4d03f" />
      <circle cx={206} cy={260} r={4} fill="#fff" opacity={0.55} />
    </>
  );
}
