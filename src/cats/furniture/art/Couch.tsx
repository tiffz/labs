import { Fade } from './Fade';

const SEATS = [33, 136.5, 240, 343.5];

/** Long, low and pink, with four cushions. */
export function CouchArt() {
  return (
    <>
      <defs>
        <Fade id="cats-couch-back" top="#e7b2bd" bottom="#c98d99" />
        <Fade id="cats-couch-seat" top="#f4d6dc" bottom="#dba9b4" />
        <Fade id="cats-couch-base" top="#d79fab" bottom="#c48996" />
        <Fade id="cats-couch-arm" top="#f0c3cd" bottom="#d5a2ae" />
      </defs>
      <rect x={42} y={0} width={18} height={20} rx={3} fill="#8f4d26" />
      <rect x={420} y={0} width={18} height={20} rx={3} fill="#8f4d26" />
      <rect
        x={27}
        y={56}
        width={426}
        height={134}
        rx={18}
        fill="url(#cats-couch-back)"
      />
      <rect
        x={27}
        y={12}
        width={426}
        height={56}
        rx={8}
        fill="url(#cats-couch-base)"
      />
      {SEATS.map((x) => (
        <rect
          key={x}
          x={x}
          y={62}
          width={103.5}
          height={46}
          rx={14}
          fill="url(#cats-couch-seat)"
        />
      ))}
      {[0, 441].map((x) => (
        <path
          key={x}
          transform={`translate(${x} 12)`}
          d="M0 6 Q0 0 6 0 H33 Q39 0 39 6 V92 Q39 110 21 110 H18 Q0 110 0 92 Z"
          fill="url(#cats-couch-arm)"
        />
      ))}
    </>
  );
}
