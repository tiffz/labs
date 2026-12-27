// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { getNotationScrollContainer } from './scrollOwner';

function box(parent: HTMLElement, scrollHeight: number, clientHeight: number): HTMLElement {
  const element = document.createElement('div');
  element.style.overflowY = 'auto';
  Object.defineProperties(element, {
    scrollHeight: { value: scrollHeight },
    clientHeight: { value: clientHeight },
  });
  parent.append(element);
  return element;
}

describe('getNotationScrollContainer', () => {
  afterEach(() => document.body.replaceChildren());

  it('scrolls the notation card when its score overflows it', () => {
    const card = box(document.body, 2000, 600);
    expect(getNotationScrollContainer(card)).toBe(card);
  });

  it('scrolls the ancestor that overflows when the card fits its score', () => {
    const column = box(document.body, 2000, 600);
    expect(getNotationScrollContainer(box(column, 1400, 1400))).toBe(column);
  });

  it('leaves it to the page when nothing around the card scrolls', () => {
    expect(getNotationScrollContainer(box(document.body, 1400, 1400))).toBeNull();
  });

  it('returns null before the card mounts', () => {
    expect(getNotationScrollContainer(null)).toBeNull();
  });
});
