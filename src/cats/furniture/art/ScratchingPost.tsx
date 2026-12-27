import { Fade } from './Fade';

/** Rope post with a dangling ball. The base is wider than the top, so it looks steady. */
export function ScratchingPostArt() {
  return (
    <>
      <defs>
        <Fade id="cats-post" top="#bd7a48" bottom="#97552d" />
        <Fade id="cats-post-pad" top="#eec3c3" bottom="#d7a3a3" />
      </defs>
      <rect x={33} y={8} width={14} height={94} fill="url(#cats-post)" />
      {Array.from({ length: 14 }, (_, i) => (
        <path
          key={i}
          d={`M33 ${16 + i * 6} L47 ${18 + i * 6} V${19.5 + i * 6} L33 ${17.5 + i * 6} Z`}
          fill="#fff"
          opacity={0.2}
        />
      ))}
      <rect
        x={10}
        y={0}
        width={60}
        height={12}
        rx={4}
        fill="url(#cats-post-pad)"
      />
      <rect
        x={16}
        y={98}
        width={48}
        height={12}
        rx={4}
        fill="url(#cats-post-pad)"
      />
      <rect x={24} y={72} width={1.6} height={26} fill="#6b4a2e" />
      <circle cx={24.8} cy={68} r={5.5} fill="#ff69b4" />
    </>
  );
}
