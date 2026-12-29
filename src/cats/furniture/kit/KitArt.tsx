import { useId } from 'react';
import { Fade } from '../art/Fade';
import { toPath, type Shape } from './shapes';

/** Draws a generated thing. y grows upward, so flip it like the rest of the furniture. */
export function KitArt({ shapes }: { shapes: readonly Shape[] }) {
  const id = useId();
  return (
    <>
      <defs>
        {shapes.map(({ fill }, i) =>
          typeof fill === 'string' ? null : <Fade key={i} id={`${id}${i}`} top={fill[0]} bottom={fill[1]} />
        )}
      </defs>
      {shapes.map(({ outline, fill }, i) => (
        <path key={i} d={toPath(outline)} fill={typeof fill === 'string' ? fill : `url(#${id}${i})`} />
      ))}
    </>
  );
}
