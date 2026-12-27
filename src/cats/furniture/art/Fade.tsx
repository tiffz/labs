/** A top-to-bottom gradient. Every piece uses it, so the whole room is lit from above. */
export function Fade({
  id,
  top,
  bottom,
}: {
  id: string;
  top: string;
  bottom: string;
}) {
  return (
    <linearGradient id={id} x1="0" x2="0" y1="1" y2="0">
      <stop offset="0" stopColor={top} />
      <stop offset="1" stopColor={bottom} />
    </linearGradient>
  );
}
