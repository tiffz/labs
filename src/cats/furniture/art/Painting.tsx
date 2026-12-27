import type { ReactNode } from 'react';
import { Fade } from './Fade';

/** Drawn over the picture, so a picture may run up to 10 units under the edge. */
function Frame({
  width,
  height,
  children,
}: {
  width: number;
  height: number;
  children: ReactNode;
}) {
  return (
    <>
      <defs>
        <Fade id="cats-painting-frame" top="#c98a5c" bottom="#a0623c" />
      </defs>
      {children}
      <path
        d={`M0 0 H${width} V${height} H0 Z M10 10 V${height - 10} H${width - 10} V10 Z`}
        fillRule="evenodd"
        fill="url(#cats-painting-frame)"
      />
    </>
  );
}

/** The household's cat, sitting for a portrait. The head is the one in `Cat.tsx`. */
export function CatPortraitArt() {
  return (
    <Frame width={100} height={140}>
      <rect x={6} y={6} width={88} height={128} fill="#f3b7bd" />
      <circle cx={50} cy={64} r={37} fill="#fdeedd" />
      <g transform="translate(6 78) scale(0.44 -0.44)" fill="#212121">
        <path d="M30 100 C-20 185 220 185 170 100 C158 80 42 80 30 100 Z" />
        <path d="M30 100 C20 40 180 40 170 100 C170 120 30 120 30 100 Z" />
        <path d="M50 70 L60 45 L80 70 Z M120 70 L140 45 L150 70 Z" />
        <circle cx={80} cy={75} r={11} fill="#fff" />
        <circle cx={120} cy={75} r={11} fill="#fff" />
        <circle cx={81} cy={75} r={5.5} />
        <circle cx={121} cy={75} r={5.5} />
        <path d="M96 85 H104 L100 90 Z" fill="#fff" />
      </g>
    </Frame>
  );
}

/** Hills at sunset. */
export function LandscapeArt() {
  return (
    <Frame width={140} height={100}>
      <defs>
        <Fade id="cats-painting-sky" top="#f7c4b4" bottom="#fdeccf" />
      </defs>
      <rect
        x={6}
        y={6}
        width={128}
        height={88}
        fill="url(#cats-painting-sky)"
      />
      <circle cx={92} cy={54} r={13} fill="#fff6e4" />
      <path
        d="M6 6 V46 C30 62 50 56 74 42 C98 30 116 38 134 48 V6 Z"
        fill="#dd98a0"
      />
      <path
        d="M6 6 V26 C40 22 60 30 86 32 C108 33 122 28 134 22 V6 Z"
        fill="#b9707c"
      />
    </Frame>
  );
}
