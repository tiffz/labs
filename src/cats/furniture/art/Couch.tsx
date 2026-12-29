import { Fade } from './Fade';

const SEATS = [33, 136.5, 240, 343.5];

/**
 * Long, low and pink, with four cushions. The two ends of each fade are close on purpose: stronger
 * ones made the couch look striped.
 */
export function CouchArt() {
  return (
    <>
      <defs>
        <Fade id="cats-couch-back" top="#f0adbb" bottom="#e69cad" />
        <Fade id="cats-couch-seat" top="#f5c7d0" bottom="#eeb7c4" />
        <Fade id="cats-couch-base" top="#e7a2b2" bottom="#eba7b6" />
        <Fade id="cats-couch-arm" top="#eba9b9" bottom="#eeb0bf" />
      </defs>
      <rect
        x={27}
        y={44}
        width={426}
        height={134}
        rx={18}
        fill="url(#cats-couch-back)"
      />
      {SEATS.map((x) => (
        <path
          key={x}
          transform={`translate(${x} 51)`}
          d="M0 11 Q0 0 11 0 H92.5 Q103.5 0 103.5 11 V24 Q103.5 44 83.5 44 H20 Q0 44 0 24 Z"
          fill="url(#cats-couch-seat)"
        />
      ))}
      <rect
        x={27}
        y={8}
        width={426}
        height={51}
        rx={11}
        fill="url(#cats-couch-base)"
      />
      {[0, 441].map((x) => (
        <path
          key={x}
          transform={`translate(${x} 0)`}
          d="M0 6 Q0 0 6 0 H33 Q39 0 39 6 V90 Q39 108 21 108 H18 Q0 108 0 90 Z"
          fill="url(#cats-couch-arm)"
        />
      ))}
    </>
  );
}
