import { isTrying } from '../../game/tries';
import { BEDS } from './beds';
import { BOWLS } from './bowls';
import { BOXES } from './boxes';
import { CATNIP } from './catnip';
import { DISPENSERS } from './dispensers';
import { FEEDERS } from './feeders';
import type { Kit } from './kit';
import { PERCHES } from './perches';
import { TREES } from './trees';

/** Things that come from a generator, by shop id. No two are alike. */
const TODAY = { cardboard_box: BOXES, ceramic_bowl: BOWLS };
export const ALL_KITS = {
  ...TODAY,
  // An older save finds places in this order, the hardest first: beds are wide, and catnip comes in one colour.
  heated_bed: BEDS,
  catnip_garden: CATNIP,
  slow_feeder: FEEDERS,
  automatic_dispenser: DISPENSERS,
  cat_tree: TREES,
  window_perch: PERCHES,
} satisfies Record<string, Kit>;
export type KitThing = keyof typeof ALL_KITS;
/** The ones in play. The rest are a proposal: see `TRY.md`. */
export const KITS: Partial<Record<KitThing, Kit>> = isTrying('things') ? ALL_KITS : TODAY;
export const isKitThing = (thing: string): thing is KitThing => thing in KITS;
