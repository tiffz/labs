import { Fade } from './Fade';

/** Hills at sunset, in a wooden frame. */
export function PaintingArt() {
  return (
    <>
      <defs>
        <Fade id="cats-painting-frame" top="#e5a77b" bottom="#c69173" />
        <Fade id="cats-painting-sky" top="#fbcabb" bottom="#fcecd1" />
      </defs>
      <rect width={140} height={100} rx={4} fill="url(#cats-painting-frame)" />
      <rect
        x={10}
        y={10}
        width={120}
        height={80}
        fill="url(#cats-painting-sky)"
      />
      <circle cx={92} cy={54} r={13} fill="#fff6e4" />
      <path
        d="M10 10 V48 C30 60 50 56 74 42 C98 30 116 38 130 46 V10 Z"
        fill="#f0adb4"
      />
      <path
        d="M10 10 V26 C40 22 60 30 86 32 C108 33 122 28 130 24 V10 Z"
        fill="#dd949f"
      />
    </>
  );
}
