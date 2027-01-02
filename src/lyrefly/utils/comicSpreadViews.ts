import {
  buildBookletReadingPages,
  bookletReadingPagesToSpreadViews,
  type BookletExplicitSpread,
  type BookletPageSlot,
} from '../../shared/zine/bookletReadingOrder';
import { labelToBookletPageNumber, spreadLabelsToPagePair } from '../../shared/zine/bookletPageLabels';

export type ComicPreviewPage = {
  id: string;
  label: string;
  imageUrl: string;
  isSpread: boolean;
  isBlank?: boolean;
};

export type ComicSpreadView = {
  id: string;
  left: ComicPreviewPage;
  right?: ComicPreviewPage;
  isSpread: boolean;
  /** Blank left page with art on the right (opening cover). */
  isOpening?: boolean;
};

function toPreviewPage(
  slot: { id: string; label: string; imageUrl: string; isBlank: boolean; isSpread?: boolean },
): ComicPreviewPage {
  return {
    id: slot.id,
    label: slot.label,
    imageUrl: slot.imageUrl,
    isSpread: Boolean(slot.isSpread),
    isBlank: slot.isBlank,
  };
}

function lyreflyPagesToBookletInputs(pages: readonly ComicPreviewPage[]): {
  pageSlots: BookletPageSlot[];
  spreadSlots: BookletExplicitSpread[];
} {
  const pageSlots: BookletPageSlot[] = [];
  const spreadSlots: BookletExplicitSpread[] = [];
  const usedNumbers = new Set<number>();
  let nextFallbackPage = 1;

  const reserveNumber = (pageNumber: number): void => {
    usedNumbers.add(pageNumber);
    if (pageNumber >= nextFallbackPage) nextFallbackPage = pageNumber + 1;
  };

  // Pass 1: reserve explicit spread page pairs first so earlier unnumbered spreads
  // never steal slots claimed by an explicit spread like "Page 2 - Page 3".
  const explicitPairByIndex = new Map<number, [number, number]>();
  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i]!;
    if (!page.isSpread) continue;
    const explicitPair = spreadLabelsToPagePair(page.label);
    if (explicitPair) {
      explicitPairByIndex.set(i, explicitPair);
      usedNumbers.add(explicitPair[0]);
      usedNumbers.add(explicitPair[1]);
    }
  }

  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i]!;
    if (page.isSpread) {
      const explicitPair = explicitPairByIndex.get(i);
      if (explicitPair) {
        spreadSlots.push({ id: page.id, pages: explicitPair, imageUrl: page.imageUrl });
        reserveNumber(explicitPair[0]);
        reserveNumber(explicitPair[1]);
        continue;
      }
      // Newly added spreads often carry a single label like "Page 2"; pair on an even left-hand start.
      let leftNum = Math.max(2, labelToBookletPageNumber(page.label) ?? nextFallbackPage);
      if (leftNum % 2 === 1) leftNum += 1;
      while (usedNumbers.has(leftNum) || usedNumbers.has(leftNum + 1)) leftNum += 2;
      spreadSlots.push({ id: page.id, pages: [leftNum, leftNum + 1], imageUrl: page.imageUrl });
      reserveNumber(leftNum);
      reserveNumber(leftNum + 1);
      continue;
    }

    let pageNumber = labelToBookletPageNumber(page.label);
    if (pageNumber === null || usedNumbers.has(pageNumber)) {
      while (usedNumbers.has(nextFallbackPage)) nextFallbackPage += 1;
      pageNumber = nextFallbackPage;
      nextFallbackPage += 1;
    }
    reserveNumber(pageNumber);
    pageSlots.push({
      id: page.id,
      pageNumber,
      imageUrl: page.imageUrl,
      label: page.label,
    });
  }

  return { pageSlots, spreadSlots };
}

/** Book-style spread views using Zine Studio booklet reading order. */
export function buildComicSpreadViews(pages: readonly ComicPreviewPage[]): ComicSpreadView[] {
  if (pages.length === 0) return [];

  const { pageSlots, spreadSlots } = lyreflyPagesToBookletInputs(pages);
  const readingPages = buildBookletReadingPages(pageSlots, spreadSlots);

  return bookletReadingPagesToSpreadViews(readingPages).map((view) => {
    const left = toPreviewPage({
      id: view.left.id,
      label: view.left.label,
      imageUrl: view.left.imageUrl,
      isBlank: view.left.isBlank,
      isSpread: view.left.isSpread,
    });
    const right = view.right
      ? toPreviewPage({
          id: view.right.id,
          label: view.right.label,
          imageUrl: view.right.imageUrl,
          isBlank: view.right.isBlank,
          isSpread: view.right.isSpread,
        })
      : undefined;

    const isOpening = Boolean(left.isBlank && right && !right.isBlank && right.imageUrl);

    return {
      id: view.id,
      left,
      right,
      isSpread: view.isSpread,
      isOpening,
    };
  });
}
