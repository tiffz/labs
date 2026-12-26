// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { materialIconCssWouldClipInk } from './materialIconGlyphReadiness';

function rect(w: number, h: number): DOMRect {
  return {
    width: w,
    height: h,
    top: 0,
    left: 0,
    right: w,
    bottom: h,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect;
}

describe('materialIconCssWouldClipInk', () => {
  it('flags overflow:hidden FOUC squares sized to the font-size', () => {
    document.body.innerHTML =
      '<span class="material-symbols-outlined">undo</span>';
    const el = document.querySelector('span') as HTMLElement;
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      overflowY: 'hidden',
      overflow: 'hidden',
      fontSize: '20px',
    } as unknown as CSSStyleDeclaration);
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(rect(20, 20));
    expect(materialIconCssWouldClipInk(el)).toBe(true);
    vi.restoreAllMocks();
  });

  it('allows overflow:visible reserved boxes', () => {
    document.body.innerHTML =
      '<span class="material-symbols-outlined">undo</span>';
    const el = document.querySelector('span') as HTMLElement;
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      overflowY: 'visible',
      overflow: 'visible',
      fontSize: '20px',
    } as unknown as CSSStyleDeclaration);
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(rect(20, 20));
    expect(materialIconCssWouldClipInk(el)).toBe(false);
    vi.restoreAllMocks();
  });

  it('flags font-size larger than the reserved FOUC box', () => {
    document.body.innerHTML =
      '<span class="material-symbols-outlined">settings</span>';
    const el = document.querySelector('span') as HTMLElement;
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      overflowY: 'visible',
      overflow: 'visible',
      fontSize: '24px',
    } as unknown as CSSStyleDeclaration);
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(rect(20, 20));
    expect(materialIconCssWouldClipInk(el)).toBe(true);
    vi.restoreAllMocks();
  });

  it('flags chrome buttons shorter than Material ink headroom', () => {
    document.body.innerHTML =
      '<button class="settings-button"><span class="material-symbols-outlined">settings</span></button>';
    const el = document.querySelector('span') as HTMLElement;
    const btn = document.querySelector('button') as HTMLElement;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((target) => {
      if (target === el) {
        return {
          overflowY: 'visible',
          overflow: 'visible',
          fontSize: '24px',
        } as unknown as CSSStyleDeclaration;
      }
      return {
        overflowY: 'visible',
        overflow: 'visible',
        fontSize: '16px',
      } as unknown as CSSStyleDeclaration;
    });
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(rect(24, 24));
    // 34px button with 24px glyph → ink (~29px) crushes into the border.
    vi.spyOn(btn, 'getBoundingClientRect').mockReturnValue(rect(34, 34));
    expect(materialIconCssWouldClipInk(el)).toBe(true);
    vi.restoreAllMocks();
  });
});
