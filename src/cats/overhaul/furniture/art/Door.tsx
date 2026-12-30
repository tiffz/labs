import { Fade } from './Fade';

/** The darkest wood in the room. */
export function DoorArt() {
  return (
    <>
      <defs>
        <Fade id="cats-door-frame" top="#c38c6f" bottom="#ae7f66" />
        <Fade id="cats-door" top="#e8a769" bottom="#ca8c6a" />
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
          fill="#bc7f5c"
          opacity={0.3}
        />
      ))}
      <circle cx={208} cy={257} r={11} fill="#f7d552" />
      <circle cx={206} cy={260} r={4} fill="#fff" opacity={0.55} />
    </>
  );
}
