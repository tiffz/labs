import { Fade } from './Fade';

/** Warm only: rainbow spines fought the pinks. */
const ROSE = '#c9737f';
const PINK = '#e39aa6';
const PEACH = '#f3bfa4';
const HONEY = '#f6d9b8';
const CREAM = '#fbeedd';
const COCOA = '#b98a7a';

/** Books from left to right, each [width, height, colour]. They stand on the shelf at `y`. */
function Books({
  x,
  y,
  books,
}: {
  x: number;
  y: number;
  books: Array<[number, number, string]>;
}) {
  let left = x;
  return books.map(([width, height, fill], i) => {
    const at = left;
    left += width + 2;
    return (
      <rect
        key={i}
        x={at}
        y={y}
        width={width}
        height={height}
        rx={3}
        fill={fill}
      />
    );
  });
}

/** Pink bookcase with three shelves of books. */
export function BookshelfArt() {
  return (
    <>
      <defs>
        <Fade id="cats-shelf-frame" top="#f0c8c8" bottom="#dfa9ab" />
        <Fade id="cats-shelf-back" top="#97502c" bottom="#b06c38" />
        <Fade id="cats-shelf-pot" top="#fbeedd" bottom="#efd2b4" />
      </defs>
      <rect
        x={0}
        y={0}
        width={320}
        height={640}
        rx={6}
        fill="url(#cats-shelf-frame)"
      />
      {[50, 242, 434].map((y) => (
        <rect
          key={y}
          x={24}
          y={y}
          width={272}
          height={170}
          rx={4}
          fill="url(#cats-shelf-back)"
        />
      ))}

      <Books
        x={32}
        y={434}
        books={[
          [34, 122, CREAM],
          [30, 108, COCOA],
          [38, 130, PEACH],
          [30, 116, ROSE],
        ]}
      />
      <path d="M212 434 H262 L270 484 H204 Z" fill="url(#cats-shelf-pot)" />
      <path
        d="M237 484 C212 494 198 520 200 546 C222 542 236 516 237 484 C238 516 252 542 274 546 C276 520 262 494 237 484 Z"
        fill="#7da06f"
      />
      <path
        d="M237 482 C218 512 222 548 237 572 C252 548 256 512 237 482 Z"
        fill="#93b483"
      />

      <Books
        x={32}
        y={242}
        books={[
          [36, 118, ROSE],
          [30, 130, HONEY],
          [40, 106, PINK],
          [32, 124, CREAM],
          [30, 112, COCOA],
        ]}
      />
      <rect
        x={233}
        y={242}
        width={32}
        height={120}
        rx={3}
        fill={PEACH}
        transform="rotate(12 233 242)"
      />

      <rect x={32} y={50} width={104} height={28} rx={3} fill={COCOA} />
      <rect x={38} y={80} width={90} height={26} rx={3} fill={PINK} />
      <rect x={34} y={108} width={82} height={24} rx={3} fill={CREAM} />
      <Books
        x={160}
        y={50}
        books={[
          [36, 126, HONEY],
          [30, 112, ROSE],
          [34, 132, PEACH],
        ]}
      />
    </>
  );
}
