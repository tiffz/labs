import { Fade } from './Fade';

/** Table lamp with a warm cream shade. */
export function LampArt() {
  return (
    <>
      <defs>
        <Fade id="cats-lamp-base" top="#b49a90" bottom="#a1847b" />
        <Fade id="cats-lamp-shade" top="#f7c781" bottom="#f8dda6" />
        <radialGradient id="cats-lamp-glow">
          <stop offset="0" stopColor="#fff3c9" stopOpacity={0.75} />
          <stop offset="1" stopColor="#fff3c9" stopOpacity={0} />
        </radialGradient>
      </defs>
      <circle data-glow cx={16} cy={27} r={27} fill="url(#cats-lamp-glow)" />
      <rect x={15} y={2} width={2} height={18} fill="url(#cats-lamp-base)" />
      <path
        d="M8 0 H24 C24 3 20 4 16 4 C12 4 8 3 8 0 Z"
        fill="url(#cats-lamp-base)"
      />
      <path d="M0 18 H32 L25 40 H7 Z" fill="url(#cats-lamp-shade)" />
      <path d="M0 18 H32 L31.4 20 H0.6 Z" fill="#e5a76b" />
    </>
  );
}
