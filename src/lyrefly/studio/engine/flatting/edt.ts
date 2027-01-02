/**
 * Exact O(W * H) 2D Euclidean Distance Transform (Felzenszwalb & Huttenlocher, 2012)
 * plus ink-strength field extraction supporting both transparent digital ink layers
 * and opaque scanned black-on-white reference layers.
 */

const INF = 1e12;

function edt1d(
  f: Float32Array,
  n: number,
  out: Float32Array,
  v: Int32Array,
  z: Float32Array,
): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;

  for (let q = 1; q < n; q += 1) {
    const fq = f[q]!;
    let s = 0;
    while (true) {
      const vk = v[k]!;
      s = ((fq + q * q) - (f[vk]! + vk * vk)) / (2 * (q - vk));
      if (s <= z[k]!) {
        k -= 1;
        if (k < 0) {
          k = 0;
          break;
        }
      } else {
        break;
      }
    }
    k += 1;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }

  k = 0;
  for (let q = 0; q < n; q += 1) {
    while (z[k + 1]! < q) k += 1;
    const dx = q - v[k]!;
    out[q] = dx * dx + f[v[k]!]!;
  }
}

/**
 * Computes exact Euclidean distance in pixels from every pixel to the nearest
 * foreground (`barrier[i] !== 0`) pixel. Returns `0` on barrier pixels and a
 * large finite cap when the entire mask is empty.
 */
export function computeEuclideanDistanceTransform(
  barrier: Uint8Array,
  width: number,
  height: number,
): Float32Array {
  const total = width * height;
  const dist = new Float32Array(total);
  if (width <= 0 || height <= 0) return dist;

  let anyInk = false;
  for (let i = 0; i < total; i += 1) {
    if (barrier[i]) {
      anyInk = true;
      break;
    }
  }
  if (!anyInk) {
    dist.fill(Math.hypot(width, height));
    return dist;
  }

  const maxDim = Math.max(width, height);
  const f = new Float32Array(maxDim);
  const d = new Float32Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float32Array(maxDim + 1);
  const colSq = new Float32Array(total);

  // Pass 1 (exact, cache-local row-major): vertical distance to nearest barrier pixel in each column.
  const maxYDist = height + 2;
  const runDist = new Int32Array(width);
  runDist.fill(maxYDist);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const next = barrier[row + x] ? 0 : runDist[x]! + 1;
      runDist[x] = next;
      colSq[row + x] = next < maxYDist ? next * next : INF;
    }
  }
  runDist.fill(maxYDist);
  for (let y = height - 1; y >= 0; y -= 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const next = barrier[row + x] ? 0 : runDist[x]! + 1;
      runDist[x] = next;
      if (next < maxYDist) {
        const sq = next * next;
        if (sq < colSq[row + x]!) colSq[row + x] = sq;
      }
    }
  }

  // Pass 2: transform each row and take square root.
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      f[x] = colSq[rowOffset + x]!;
    }
    edt1d(f, width, d, v, z);
    for (let x = 0; x < width; x += 1) {
      dist[rowOffset + x] = Math.sqrt(Math.max(0, d[x]!));
    }
  }

  return dist;
}

/**
 * Extracts a continuous [0..255] ink-strength field from RGBA reference pixels.
 * Transparent digital ink layers use alpha directly; opaque white-backed scanned
 * ink layers automatically switch to luminance darkness so scanned pages flat cleanly.
 */
export function extractInkStrengthField(
  refData: Uint8ClampedArray,
  width: number,
  height: number,
): Uint8Array {
  const total = width * height;
  const field = new Uint8Array(total);
  if (total === 0) return field;

  // Detect whether the reference image is an opaque paper scan (e.g. linked PageRevision)
  // by sampling border pixels: opaque bright border => white paper with dark lines.
  const stride = Math.max(1, Math.floor(total / 256));
  let sampled = 0;
  let opaqueBright = 0;
  for (let i = 0; i < total; i += stride) {
    const o = i * 4;
    const a = refData[o + 3] ?? 0;
    const r = refData[o] ?? 0;
    const g = refData[o + 1] ?? 0;
    const b = refData[o + 2] ?? 0;
    sampled += 1;
    if (a > 240 && r > 220 && g > 220 && b > 220) opaqueBright += 1;
  }
  const opaquePaperScan = sampled > 0 && opaqueBright / sampled > 0.55;

  if (opaquePaperScan) {
    for (let i = 0; i < total; i += 1) {
      const o = i * 4;
      const a = refData[o + 3] ?? 0;
      if (a === 0) continue;
      const luma = 0.299 * (refData[o] ?? 0) + 0.587 * (refData[o + 1] ?? 0) + 0.114 * (refData[o + 2] ?? 0);
      field[i] = Math.round(((255 - luma) * a) / 255);
    }
    return field;
  }

  for (let i = 0; i < total; i += 1) {
    field[i] = refData[i * 4 + 3] ?? 0;
  }
  return field;
}

/** Thresholds continuous ink strength into a binary barrier mask using flatting tolerance. */
export function buildBinaryInkMask(
  inkStrength: Uint8Array,
  tolerance: number,
): Uint8Array {
  const thresh = Math.max(28, Math.min(180, 128 - Math.round(tolerance)));
  const mask = new Uint8Array(inkStrength.length);
  for (let i = 0; i < inkStrength.length; i += 1) {
    if (inkStrength[i]! >= thresh) mask[i] = 1;
  }
  return mask;
}
