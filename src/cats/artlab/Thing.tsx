import type { Kit, Traits } from '../furniture/kit/kit';
import { KitArt } from '../furniture/kit/KitArt';
import type { Tone } from '../furniture/kit/palette';
import { boxOf } from '../furniture/kit/shapes';

/** One generated thing. `zoom` is screen pixels per drawing unit. */
export function Thing({ kit, traits, tone, zoom }: { kit: Kit; traits: Traits; tone?: Tone; zoom: number }) {
  const shapes = kit.draw(traits, tone);
  const { left, right, bottom, top } = boxOf(shapes.map(({ outline }) => outline));
  const [w, h] = [right - left, top - bottom];
  return (
    <svg viewBox={`${left} ${-top} ${w} ${h}`} width={w * zoom} height={h * zoom} aria-hidden="true">
      <g transform="scale(1 -1)">
        <KitArt shapes={shapes} />
      </g>
    </svg>
  );
}
