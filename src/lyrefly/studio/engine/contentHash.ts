/**
 * Fast synchronous deterministic 64-bit FNV-1a hex hash for tile/composite bytes.
 * Used to content-address immutable Drive files (`{layer}__{tx}_{ty}__{hash8}.png`)
 * and detect same-tile cross-device conflicts without async SubtleCrypto edge cases.
 */
export function hashBytesHex(bytes: Uint8Array, len = 12): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i]!;
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= b + ((i * 31) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex =
    ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0'));
  return hex.slice(0, Math.max(8, Math.min(16, len)));
}

/** True when a 32-bit RGBA canvas has zero non-transparent pixels (erased tile). */
export function isTileCanvasEmpty(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return true;
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < data.length; i += 4) {
    if ((data[i] ?? 0) > 0) return false;
  }
  return true;
}
