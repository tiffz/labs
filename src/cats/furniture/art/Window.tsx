import { Fade } from './Fade';

const CLOUD =
  'M0 0 H104 C122 0 122 26 102 26 C100 46 74 52 62 38 C48 54 20 46 22 26 C-2 30 -14 0 0 0 Z';

/** Thin dark frame and four panes, looking out over hills. */
export function WindowArt() {
  return (
    <>
      <defs>
        <Fade id="cats-window-frame" top="#8d6e63" bottom="#a0522d" />
        <Fade id="cats-window-sky" top="#b4e0f2" bottom="#fdf1e2" />
        <Fade id="cats-window-sill" top="#ffeee6" bottom="#e6b87d" />
      </defs>
      <rect
        x={0}
        y={16}
        width={630}
        height={464}
        rx={8}
        fill="url(#cats-window-frame)"
      />
      <rect
        x={8}
        y={24}
        width={614}
        height={448}
        rx={4}
        fill="url(#cats-window-sky)"
      />
      <path
        d={CLOUD}
        transform="translate(98 338)"
        fill="#fff"
        opacity={0.95}
      />
      <path
        d={CLOUD}
        transform="translate(438 384) scale(0.72)"
        fill="#fff"
        opacity={0.85}
      />
      <path
        d="M8 24 V150 C120 214 230 206 340 164 C450 124 540 150 622 186 V24 Z"
        fill="#d5e6c3"
      />
      <path
        d="M8 24 V104 C140 84 250 100 370 124 C470 144 560 128 622 96 V24 Z"
        fill="#b9d6a4"
      />
      <rect x={499} y={116} width={10} height={44} fill="#a9795a" />
      <ellipse cx={504} cy={184} rx={36} ry={42} fill="#94bd86" />
      <rect
        x={312.5}
        y={24}
        width={5}
        height={448}
        fill="url(#cats-window-frame)"
      />
      <rect
        x={8}
        y={246}
        width={614}
        height={5}
        fill="url(#cats-window-frame)"
      />
      <rect
        x={-8}
        y={0}
        width={646}
        height={16}
        rx={4}
        fill="url(#cats-window-sill)"
      />
    </>
  );
}
