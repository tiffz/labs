/**
 * Centerline-bounded anti-alias flat expansion ("Scale Up to Darkest Pixel",
 * inspired by Clip Studio Paint & BPelt).
 *
 * Unlike naive morphological dilation — which blasts color straight through thin
 * 1.5 px hairlines onto the far side — gradient-ascent expansion climbs strictly
 * INTO the darker ink centerline and halts at the medial ridge or opaque ink core.
 * Result: zero white halos under soft Pentel strokes AND zero bleed across hairlines.
 */

const N4X = [-1, 1, 0, 0] as const;
const N4Y = [0, 0, -1, 1] as const;

/**
 * Expands a binary fill mask up to `expandPx` rings into adjacent anti-aliased
 * ink pixels while halting at the ink stroke's darkest centerline ridge.
 */
export function expandMaskToInkCenterline(
  filledMask: Uint8Array,
  inkStrength: Uint8Array,
  width: number,
  height: number,
  expandPx: number,
): Uint8Array {
  const maxSteps = Math.max(0, Math.min(8, Math.round(expandPx)));
  if (maxSteps === 0) return filledMask;

  const total = width * height;
  const out = new Uint8Array(filledMask);
  // Seed frontier with filled pixels adjacent to at least one unfilled ink pixel.
  let frontier: number[] = [];
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = row + x;
      if (!out[idx]) continue;
      if (
        (x > 0 && !out[idx - 1] && inkStrength[idx - 1]! > 0) ||
        (x + 1 < width && !out[idx + 1] && inkStrength[idx + 1]! > 0) ||
        (y > 0 && !out[idx - width] && inkStrength[idx - width]! > 0) ||
        (y + 1 < height && !out[idx + width] && inkStrength[idx + width]! > 0)
      ) {
        frontier.push(idx);
      }
    }
  }

  for (let ring = 0; ring < maxSteps && frontier.length > 0; ring += 1) {
    const nextFrontier: number[] = [];
    const toFill: number[] = [];
    const toPropagate: number[] = [];

    for (let k = 0; k < frontier.length; k += 1) {
      const pIdx = frontier[k]!;
      const px = pIdx % width;
      const py = (pIdx - px) / width;
      const pStr = inkStrength[pIdx]!;

      for (let d = 0; d < 4; d += 1) {
        const qx = px + N4X[d]!;
        const qy = py + N4Y[d]!;
        if (qx < 0 || qx >= width || qy < 0 || qy >= height) continue;
        const qIdx = qy * width + qx;
        if (out[qIdx]) continue;

        const qStr = inkStrength[qIdx]!;
        // Never expand into empty non-ink background on the far side of a thin line.
        if (qStr === 0) continue;
        // Climb uphill into the ink stroke; refuse to descend down the far slope.
        if (qStr < pStr - 12) continue;

        toFill.push(qIdx);

        // Check whether `q` has already reached the opaque ink core or local centerline ridge.
        const beyondX = qx + N4X[d]!;
        const beyondY = qy + N4Y[d]!;
        const beyondStr =
          beyondX >= 0 && beyondX < width && beyondY >= 0 && beyondY < height
            ? inkStrength[beyondY * width + beyondX]!
            : 0;
        const atDarkCore = qStr >= 228;
        const atMedialRidge = beyondStr < qStr - 12;

        if (!atDarkCore && !atMedialRidge) {
          toPropagate.push(qIdx);
        }
      }
    }

    for (let i = 0; i < toFill.length; i += 1) {
      out[toFill[i]!] = 1;
    }
    const seenNext = new Uint8Array(total);
    for (let i = 0; i < toPropagate.length; i += 1) {
      const idx = toPropagate[i]!;
      if (!seenNext[idx]) {
        seenNext[idx] = 1;
        nextFrontier.push(idx);
      }
    }
    frontier = nextFrontier;
  }

  return out;
}
