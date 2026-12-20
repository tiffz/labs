// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { stanzaTransportHotkeyFor } from './stanzaTransportHotkeys';

function press(
  code: string,
  target: Element | null,
  mods: Partial<KeyboardEvent> = {},
  focusMovedByPointer = true
) {
  return stanzaTransportHotkeyFor(
    {
      code,
      key: code,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      target,
      ...mods,
    } as KeyboardEvent,
    { focusMovedByPointer }
  );
}

function mount(html: string): Element {
  document.body.innerHTML = html;
  return document.body.querySelector('[data-t]')!;
}

describe('stanzaTransportHotkeyFor', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('Space and K toggle play from the page', () => {
    const el = mount('<div data-t></div>');
    expect(press('Space', el)).toBe('toggle-play');
    expect(press('KeyK', el)).toBe('toggle-play');
  });

  it('M splits even when a button has focus (clicking Play gives Play focus)', () => {
    const el = mount('<button data-t>Play</button>');
    expect(press('KeyM', el)).toBe('split');
  });

  it('Space on a clicked button plays, not re-clicks it', () => {
    const el = mount('<button data-t>Split at playhead</button>');
    expect(press('Space', el, {}, true)).toBe('toggle-play');
  });

  it('Space on a button reached with Tab presses that button', () => {
    const el = mount('<button data-t>Split at playhead</button>');
    expect(press('Space', el, {}, false)).toBeNull();
    // M has no meaning for a button, so it still splits.
    expect(press('KeyM', el, {}, false)).toBe('split');
  });

  it('leaves keys to text fields and widgets that own them', () => {
    for (const html of [
      '<input data-t />',
      '<textarea data-t></textarea>',
      '<div contenteditable="true" data-t></div>',
      '<canvas role="slider" data-t></canvas>',
      '<div role="menu"><div role="menuitem" data-t></div></div>',
      '<div role="checkbox" data-t></div>',
    ]) {
      const el = mount(html);
      expect(press('Space', el), html).toBeNull();
      expect(press('KeyM', el), html).toBeNull();
    }
  });

  it('ignores modified keys and other keys', () => {
    const el = mount('<div data-t></div>');
    expect(press('KeyM', el, { metaKey: true })).toBeNull();
    expect(press('Space', el, { ctrlKey: true })).toBeNull();
    expect(press('KeyJ', el)).toBeNull();
  });
});
