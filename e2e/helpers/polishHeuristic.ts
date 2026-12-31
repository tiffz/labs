/**
 * The small faults an eye catches and other checks miss: arrows that do not match, a number cut in
 * half, a button in the wrong font, neighbours that are almost the same height.
 *
 * Each rule measures what is drawn, not how it was written, so any way of building the control can
 * pass. The rules and their reasons are in docs/RESPONSIVE_DESIGN.md § Polish.
 *
 * Runs inside page.evaluate, so it must hold everything it needs.
 */
export type PolishFault = {
  rule: string;
  control: string;
  detail: string;
  /** Left, top, width and height in the window. */
  box: number[];
};

/** Of the whole page, or only of what `rootSelector` finds. */
export function runPolishHeuristicInBrowser(
  rootSelector: string | void
): PolishFault[] {
  const root =
    (rootSelector && document.querySelector(rootSelector)) || document.body;
  const ARROW_ICONS =
    /^(expand_(more|less)|arrow_drop_(down|up)|keyboard_arrow_(down|up)|unfold_more)$/;
  const ARROW_TEXT = /^[▾▼⌄˅▴▲]$/;
  const ARROW_SVG =
    'svg:is([data-testid^="Expand"], [data-testid^="KeyboardArrow"], [data-testid^="ArrowDrop"])';
  const CONTROL =
    'button, [role="button"], [role="combobox"], select, summary, .MuiInputBase-root';
  /** Input types that show their value as text. */
  const TYPED = /^(text|number|tel|search|url|email|password)$/;
  const faults: PolishFault[] = [];

  const visible = (el: Element) => {
    const box = el.getBoundingClientRect();
    return (
      box.width > 4 &&
      box.height > 4 &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      !el.closest('[aria-hidden="true"], .sr-only, [data-labs-polish-exempt]')
    );
  };
  const name = (el: Element) => {
    const text =
      el.getAttribute('aria-label') ||
      el.textContent ||
      el.getAttribute('name') ||
      '';
    const label = text.trim().replace(/\s+/g, ' ').slice(0, 32);
    return `${el.tagName.toLowerCase()}${el.classList[0] ? `.${el.classList[0]}` : ''} "${label}"`;
  };
  const add = (rule: string, el: Element, detail: string) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    const box = [left, top, width, height].map(Math.round);
    faults.push({ rule, control: name(el), detail, box });
  };

  // A select the browser draws brings its own arrow, against the edge, in another shape per browser.
  for (const select of root.querySelectorAll('select')) {
    if (!visible(select) || select.multiple || select.size > 1) continue;
    if (getComputedStyle(select).appearance !== 'none') {
      add(
        'arrow-not-shared',
        select,
        'the browser draws this arrow; use LabsSelect'
      );
    }
  }

  const controls = [...root.querySelectorAll(CONTROL)].filter(visible);

  // The arrow of a menu or a panel, drawn from an icon set or a text character. MUI's own Select keeps its arrow,
  // which draws the same shape.
  for (const control of controls) {
    if (!control.matches('[aria-haspopup], [aria-expanded]')) continue;
    if (control.closest('.MuiInputBase-root')) continue;
    if (control.querySelector(ARROW_SVG)) {
      add(
        'arrow-not-shared',
        control,
        'draws an MUI icon; use LabsDisclosureChevron'
      );
    }
    for (const part of control.querySelectorAll('span, i')) {
      const text =
        part.childElementCount === 0 ? (part.textContent ?? '').trim() : '';
      if (ARROW_ICONS.test(text) || ARROW_TEXT.test(text)) {
        add(
          'arrow-not-shared',
          control,
          `draws "${text}"; use LabsDisclosureChevron`
        );
      }
    }
  }

  for (const arrow of root.querySelectorAll('.labs-disclosure-chevron')) {
    const control =
      arrow.closest(CONTROL) ?? arrow.parentElement?.querySelector('select');
    if (!control || !visible(control)) continue;
    const box = arrow.getBoundingClientRect();
    const host = control.getBoundingClientRect();
    const offCentre = box.top + box.height / 2 - (host.top + host.height / 2);
    if (Math.abs(offCentre) > 1) {
      add(
        'arrow-off-centre',
        control,
        `${offCentre.toFixed(1)}px from the middle`
      );
    }
    const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
    while (control.tagName !== 'SELECT' && walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      const text = range.getBoundingClientRect();
      const gap = box.left - text.right;
      if (text.width > 0 && text.left < box.left && gap < 3) {
        add(
          'arrow-touches-text',
          control,
          `${gap.toFixed(1)}px between the text and the arrow`
        );
      }
    }
  }

  // A short number that does not fit its field. `scrollWidth` does not report this for an input.
  const pen = document.createElement('canvas').getContext('2d');
  for (const input of root.querySelectorAll('input')) {
    if (
      !pen ||
      !TYPED.test(input.type) ||
      !visible(input) ||
      !/^-?[\d.,:/%]{1,7}$/.test(input.value)
    )
      continue;
    const style = getComputedStyle(input);
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const spacing = (parseFloat(style.letterSpacing) || 0) * input.value.length;
    const needs = pen.measureText(input.value).width + spacing;
    // Not clientWidth: Chromium leaves an input's padding out of it.
    const edges = [
      style.paddingLeft,
      style.paddingRight,
      style.borderLeftWidth,
      style.borderRightWidth,
    ];
    const has = edges.reduce(
      (room, edge) => room - parseFloat(edge),
      input.offsetWidth
    );
    if (needs > has + 1) {
      add(
        'number-cut-off',
        input,
        `needs ${needs.toFixed(0)}px and has ${has.toFixed(0)}px`
      );
    }
  }

  // Buttons and fields do not inherit the page font unless told to.
  const pageFont = getComputedStyle(document.body).fontFamily;
  for (const control of root.querySelectorAll(
    'button, input, select, textarea'
  )) {
    if (!visible(control)) continue;
    if (control instanceof HTMLInputElement && !TYPED.test(control.type))
      continue;
    const words =
      control.tagName === 'BUTTON'
        ? (control as HTMLElement).innerText
        : 'field';
    const font = getComputedStyle(control).fontFamily;
    if (
      /[a-z]{2}/i.test(words) &&
      /^(Arial|monospace|system-ui|-webkit-small-control)$/.test(font) &&
      font !== pageFont
    ) {
      add(
        'wrong-font',
        control,
        `${font}, but the page is ${pageFont.split(',')[0]}`
      );
    }
  }

  // Two boxed neighbours on one row, almost but not quite the same height.
  const hasBox = (el: Element) => {
    const style = getComputedStyle(el);
    const clear = /^rgba\(.*, 0\)$|^transparent$/;
    const outlined =
      parseFloat(style.borderTopWidth) > 0 && !clear.test(style.borderTopColor);
    return (
      outlined ||
      !clear.test(style.backgroundColor) ||
      style.backgroundImage !== 'none'
    );
  };
  /** A button inside a split button or a segmented control is as tall as the frame around it. */
  const frameOf = (el: HTMLElement) => {
    let frame = el;
    let parent = el.parentElement;
    for (
      let level = 0;
      parent && level < 4;
      level += 1, parent = parent.parentElement
    ) {
      if (hasBox(parent) && parent.offsetHeight - el.offsetHeight < 20)
        frame = parent;
    }
    return frame;
  };
  const frames = new Set<HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>(
    'button, select, input, [role="button"]'
  )) {
    if (
      !visible(el) ||
      (el instanceof HTMLInputElement && !TYPED.test(el.type))
    )
      continue;
    const frame = frameOf(el);
    if (hasBox(frame)) frames.add(frame);
  }
  const boxes = [...frames].map((el) => ({
    el,
    box: el.getBoundingClientRect(),
  }));
  for (const { el, box } of boxes) {
    const next = boxes
      .filter(({ box: other }) => {
        const gap = other.left - box.right;
        const level = Math.abs(
          other.top + other.height / 2 - (box.top + box.height / 2)
        );
        return gap >= 0 && gap <= 16 && level <= 3;
      })
      .sort((a, b) => a.box.left - b.box.left)[0];
    // offsetHeight, so an active item that a transform enlarges still counts as level.
    const differ = next ? Math.abs(next.el.offsetHeight - el.offsetHeight) : 0;
    if (next && differ > 1 && differ < 10) {
      add(
        'uneven-row',
        el,
        `${el.offsetHeight}px beside ${name(next.el)} at ${next.el.offsetHeight}px`
      );
    }
  }
  return faults;
}
