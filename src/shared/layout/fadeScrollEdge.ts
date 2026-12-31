const FADE = 'linear-gradient(to right, #000 calc(100% - var(--fade-scroll-edge, 32px)), transparent)';

/**
 * Ref for a row that scrolls sideways: fades its right edge while more of the row lies there.
 *
 * A phone shows no scroll bar, so a row cut flat at the edge looks broken, or complete. CSS cannot
 * ask whether an element overflows, so this measures it.
 *
 * ```tsx
 * <div className="filters" ref={fadeScrollEdge}>
 * ```
 *
 * In a row of bare words the edge can fall between two of them, where a short fade has nothing to
 * fade. Set `--fade-scroll-edge` on the row to a width that always reaches into a word.
 */
export function fadeScrollEdge(row: HTMLElement | null): (() => void) | undefined {
  if (!row || typeof ResizeObserver === 'undefined') return undefined;

  const measure = () => {
    const more = row.scrollWidth - row.clientWidth - row.scrollLeft > 1;
    row.style.maskImage = more ? FADE : '';
  };

  // The items too: a late font or a new item makes the row longer without resizing the row itself.
  const sizes = new ResizeObserver(measure);
  const watch = () => {
    for (const item of row.children) sizes.observe(item);
  };
  const items = new MutationObserver(watch);

  sizes.observe(row);
  watch();
  items.observe(row, { childList: true });
  row.addEventListener('scroll', measure, { passive: true });

  return () => {
    sizes.disconnect();
    items.disconnect();
    row.removeEventListener('scroll', measure);
  };
}
