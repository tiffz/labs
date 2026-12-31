/**
 * The share of the page's words set under 12px, in whole percent. Runs in the page, so it must not
 * use anything outside itself.
 */
export function smallTextShareInBrowser(): number {
  const MIN_PX = 12;
  let words = 0;
  let small = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const parent = walker.currentNode.parentElement;
    const count =
      walker.currentNode.textContent?.trim().split(/\s+/).filter(Boolean)
        .length ?? 0;
    if (
      !parent ||
      count === 0 ||
      !parent.checkVisibility({
        visibilityProperty: true,
        opacityProperty: true,
      })
    )
      continue;
    // Music notation and icons are drawings, though both are made of text. The LOCAL badge never ships.
    if (
      parent.closest(
        'svg, .material-symbols-outlined, .material-icons, script, style, .labs-local-dev-badge'
      )
    )
      continue;
    words += count;
    if (parseFloat(getComputedStyle(parent).fontSize) < MIN_PX) small += count;
  }
  return words === 0 ? 0 : Math.round((small / words) * 100);
}
