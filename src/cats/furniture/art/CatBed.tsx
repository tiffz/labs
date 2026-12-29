import { Fade } from './Fade';

/** A plump round bed that dips at the front. The owner found a stiffer one, like a tiny couch, not cozy. */
export function CatBedArt() {
  return (
    <>
      <defs>
        <Fade id="cats-bed-back" top="#f3b5c2" bottom="#edabba" />
        <Fade id="cats-bed-cushion" top="#fff6e8" bottom="#f8e4cf" />
      </defs>
      <path
        d="M2 44 C2 76 44 95 100 95 C156 95 198 76 198 44 C198 28 160 14 100 14 C40 14 2 28 2 44 Z"
        fill="url(#cats-bed-back)"
      />
      <path
        d="M24 48 C24 68 58 78 100 78 C142 78 176 68 176 48 C172 26 28 26 24 48 Z"
        fill="#e498aa"
      />
      <path
        d="M27 43 C24 62 54 72 100 72 C146 72 176 62 173 43 C168 20 32 20 27 43 Z"
        fill="url(#cats-bed-cushion)"
      />
      <CatBedFront />
    </>
  );
}

/** The front edge, which covers the lower half of a cat in the bed. */
export function CatBedFront() {
  return (
    <>
      <defs>
        <Fade id="cats-bed-front" top="#f2b3c1" bottom="#e79eaf" />
      </defs>
      <path
        d="M2 44 C6 52 18 53 28 46 C46 34 72 31 100 31 C128 31 154 34 172 46 C182 53 194 52 198 44 C200 16 160 0 100 0 C40 0 0 16 2 44 Z"
        fill="url(#cats-bed-front)"
      />
    </>
  );
}
