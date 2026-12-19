/**
 * Which key presses reach Stanza's transport shortcuts (Space / K = play-pause, M = split).
 *
 * A drummer clicks Play with a stick hand and then works the page from a foot pedal, which sends
 * Space or arrow keys. Two rules used to break that:
 * - M was ignored whenever a button had focus, and clicking Play gives Play focus.
 * - Space pressed the last button you clicked, so "Split at playhead" then Space split again.
 *
 * Text entry and widgets that own their keys still get them. A button reached with Tab keeps Space,
 * because Space pressing a focused button is how keyboard users operate it.
 */

/** Roles whose own keyboard handling must win over page shortcuts. */
const KEY_OWNING_ROLES = new Set([
  'slider',
  'spinbutton',
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'option',
  'menu',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'checkbox',
  'switch',
  'radio',
  'tab',
  'separator',
]);

function ownsItsKeys(el: Element): boolean {
  if (el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return true;
  const roled = el.closest('[role]');
  const role = roled?.getAttribute('role');
  return role != null && KEY_OWNING_ROLES.has(role);
}

function isButtonLike(el: Element): boolean {
  return el.closest('button, [role="button"], a[href]') != null;
}

export type StanzaTransportHotkey = 'toggle-play' | 'split';

/** The transport action for this key press, or `null` to leave it alone. */
export function stanzaTransportHotkeyFor(
  e: Pick<KeyboardEvent, 'code' | 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'target'>,
  /**
   * Whether focus last moved by pointer (click / tap) rather than Tab. The caller tracks it:
   * `:focus-visible` cannot, because Chromium sets it on a clicked button as soon as a key is pressed.
   */
  opts: { focusMovedByPointer: boolean },
): StanzaTransportHotkey | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  const action: StanzaTransportHotkey | null =
    e.code === 'Space' || e.code === 'KeyK' ? 'toggle-play' : e.code === 'KeyM' ? 'split' : null;
  if (!action) return null;
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return action;
  if (ownsItsKeys(target)) return null;
  // Space activates a button the user tabbed to; a clicked button gives it up.
  if (e.code === 'Space' && isButtonLike(target) && !opts.focusMovedByPointer) return null;
  return action;
}
