/**
 * The element playback scrolls to follow the song, or null for the page itself.
 *
 * On a wide screen the notation card has a fixed height and scrolls. On a tablet or phone the card
 * grows to fit its score, and an ancestor or the page scrolls instead: scrolling the card would do
 * nothing. Words follows one owner only, never a nested scroller per section.
 */
export function getNotationScrollContainer(
  notationCard: HTMLElement | null
): HTMLElement | null {
  let element = notationCard;
  while (element && element !== document.body) {
    const { overflowY } = getComputedStyle(element);
    const canScroll = overflowY === 'auto' || overflowY === 'scroll';
    if (canScroll && element.scrollHeight > element.clientHeight + 1) return element;
    element = element.parentElement;
  }
  return null;
}
