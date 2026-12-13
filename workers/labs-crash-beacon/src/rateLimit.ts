/**
 * Fixed-window counters held in memory only. The key is the caller's IP, and it never reaches
 * storage: a restart forgets it, which is the point. A restart also resets the limits, so these
 * cap a burst, not a day; the signature cap and the issue caps bound the rest.
 */
export class WindowLimiter {
  private readonly counts = new Map<
    string,
    { windowStart: number; count: number }
  >();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    /** Stop tracking new keys past this, so a spray of spoofed IPs cannot grow the map. */
    private readonly maxKeys = 5000
  ) {}

  /** True and counted, or false when this key has used its window. */
  allow(key: string, now: number): boolean {
    const windowStart = Math.floor(now / this.windowMs) * this.windowMs;
    const entry = this.counts.get(key);
    if (!entry || entry.windowStart !== windowStart) {
      if (!entry && this.counts.size >= this.maxKeys) {
        this.evict(windowStart);
        if (this.counts.size >= this.maxKeys) return false;
      }
      this.counts.set(key, { windowStart, count: 1 });
      return true;
    }
    if (entry.count >= this.limit) return false;
    entry.count += 1;
    return true;
  }

  private evict(currentWindowStart: number): void {
    for (const [key, entry] of this.counts) {
      if (entry.windowStart !== currentWindowStart) this.counts.delete(key);
    }
  }

  /** For tests. */
  get size(): number {
    return this.counts.size;
  }
}
