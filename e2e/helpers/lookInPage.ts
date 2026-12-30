/**
 * The page side of `npm run look` (scripts/look.mjs): the faults no other helper here measures, and what a
 * press changed. It runs in the page (`addInitScript(installLook)`), so it must hold all that it needs.
 * e2e/smoke/look-checks.spec.ts proves that each rule can fail and can pass.
 */
type Mark = { el: Element; box: DOMRect; text: string; control: Element | null };

declare global {
  interface Window {
    look: ReturnType<typeof installLook>;
  }
}

export function installLook() {
  const PRESS = 'button, summary, [role="button"], [role="tab"], [role="switch"], [role="combobox"], [role^="menuitem"], [aria-haspopup]';
  const CONTROL = `${PRESS}, a[href], input, select, textarea, [role="slider"], [role="option"]`;
  const OPENS = 'summary, [aria-haspopup]:not([aria-haspopup="false"]), [aria-expanded="false"], [role="combobox"]';
  /** Pressing these does nothing, and should not. */
  const SPENT = ':disabled, [aria-disabled="true"], [aria-selected="true"], [aria-checked="true"], [aria-pressed="true"], [aria-current]';
  const PICTURE = 'svg, img, canvas, video, iframe, [type="checkbox"], [type="radio"], [type="range"], .material-icons, [class*="material-symbols"]';
  const DIALOG = '[role="dialog"]';
  const CLEAR = /^rgba\(.*, 0\)$|^transparent$/;

  const css = (el: Element) => getComputedStyle(el);
  const px = parseFloat;
  const everything = () => [...document.body.querySelectorAll('*')];
  const boxOf = (el: Element) => el.getBoundingClientRect();
  const rect = (left: number, top: number, right: number, bottom: number) => new DOMRect(left, top, right - left, bottom - top);
  const around = (a: DOMRect, b: DOMRect) => rect(Math.min(a.left, b.left), Math.min(a.top, b.top), Math.max(a.right, b.right), Math.max(a.bottom, b.bottom));
  const both = (a: DOMRect, b: DOMRect) => rect(Math.max(a.left, b.left), Math.max(a.top, b.top), Math.min(a.right, b.right), Math.min(a.bottom, b.bottom));
  const size = (b: DOMRect) => b.width * b.height;
  const midX = (b: DOMRect) => b.left + b.width / 2;
  const midY = (b: DOMRect) => b.top + b.height / 2;
  /** On a phone `innerWidth` grows when something sticks out, so it cannot tell. */
  const screen = () => rect(0, 0, document.documentElement.clientWidth, document.documentElement.clientHeight);
  const shape = (b: DOMRect) => [b.left, b.top, b.width, b.height].map(Math.round);
  const layer = (el: Element | null, how: RegExp): Element | null => (!el || how.test(css(el).position) ? el : layer(el.parentElement, how));
  /** Off the screen, where no scroll reaches: a drawer that is shut. */
  const shutAway = (el: Element) => {
    const [box, { right, bottom }] = [boxOf(el), screen()];
    return box.right <= 0 || box.bottom + scrollY <= 0 || ((box.left >= right || box.top >= bottom) && layer(el, /fixed/) !== null);
  };
  const drawn = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !shutAway(el);
  /** On screen, and not a double that is there for looks. The frame of a Material field is a hidden fieldset. */
  const visible = (el: Element) => boxOf(el).width > 2 && boxOf(el).height > 2 && drawn(el) && !el.closest('[aria-hidden="true"]:not(fieldset), [inert], .sr-only');
  const texts = (el: Element) => [...el.childNodes].filter((node) => node.nodeType === 3 && node.textContent!.trim());
  const join = (nodes: Node[]) => nodes.map((node) => node.textContent).join(' ').replace(/\s+/g, ' ').trim();
  /** The words in it, less the names that an icon font turns into pictures. */
  const words = (el: Element) => join([el, ...el.querySelectorAll('*')].filter((e) => !e.closest(`${PICTURE}, script, style`)).flatMap(texts));
  const name = (el: Element) => {
    const label = el.getAttribute('aria-label') || words(el) || el.getAttribute('placeholder') || el.getAttribute('title');
    const own = [...el.classList].find((c) => !/^(css-|Mui)/.test(c)) ?? (label ? '' : el.classList[0]);
    return `${el.tagName.toLowerCase()}${own ? `.${own}` : ''}${label ? ` "${label.slice(0, 36)}"` : ''}`;
  };
  /** Its tag and class, and those of what is around it: alike for things built alike. */
  const kind = (el: Element | null, depth = 3): string => (el && depth ? `${el.tagName}.${el.classList[0] ?? ''}<${kind(el.parentElement, depth - 1)}` : '');
  /** Has an edge the eye can see: a border on three sides or more, or a shadow. */
  const framed = (el: Element) => {
    const s = css(el);
    const sides = (['Top', 'Right', 'Bottom', 'Left'] as const).filter((side) => px(s[`border${side}Width`]) > 0 && !CLEAR.test(s[`border${side}Color`]));
    return sides.length > 2 || (s.boxShadow !== 'none' && !/inset|, 0\) /.test(s.boxShadow));
  };
  const fill = (el: Element | null): string => (!el ? 'rgb(255, 255, 255)' : CLEAR.test(css(el).backgroundColor) ? fill(el.parentElement) : css(el).backgroundColor);
  /** A picture, or a box with an edge or a fill of its own. */
  const solid = (el: Element) => el.matches(PICTURE) || framed(el) || css(el).backgroundImage !== 'none' || fill(el) !== fill(el.parentElement);
  /** What lies over that point of `el`: from what a press there would hit, up to all of it that does not hold `el` too. */
  const above = (el: Element, x: number, y: number) => {
    // Words that let a press through are not found at a point, yet something can still lie over them.
    const clear = css(el).pointerEvents === 'none';
    if (clear) (el as HTMLElement).style.setProperty('pointer-events', 'auto', 'important');
    const [stack, here]: Element[][] = [[], document.elementsFromPoint(x, y)];
    if (clear) (el as HTMLElement).style.removeProperty('pointer-events');
    // The corner of a round button is not part of it.
    if (here.some((e) => el.contains(e))) for (let hit = here[0]; !hit.contains(el) && !el.contains(hit); hit = hit.parentElement!) stack.push(hit);
    return stack;
  };

  function faults(selector = 'body') {
    const root = document.querySelector(selector) ?? document.body;
    const whole = root === document.body;
    const { width, height } = screen();
    const found: { rule: string; name: string; box: number[]; detail: string }[] = [];
    const add = (rule: string, el: Element, box: DOMRect, detail: string) => {
      const [x, y, w, h] = shape(box);
      found.push({ rule, name: name(el), box: [x, whole ? y + Math.round(scrollY) : y, w, h], detail });
    };
    const all = [...root.querySelectorAll('*')].filter((el) => !el.closest('svg *, script, style') && visible(el));
    /** A panel may hold words, or scroll, itself. */
    const andRoot = whole ? all : [root, ...all];
    const solids = new Set(all.filter(solid));
    const fontSize = (el: Element) => px(css(el).fontSize);

    /** All that has ink: words, pictures, and boxes with an edge or a fill. */
    const marks = () =>
      andRoot.flatMap((el): Mark[] => {
        const control = el.closest(CONTROL);
        const made: Mark[] = solids.has(el) ? [{ el, box: boxOf(el), text: '', control }] : [];
        const lines = el.closest(`${PICTURE}, option`) ? [] : texts(el);
        if (!lines.length) return made;
        const range = document.createRange();
        const box = lines.map((node) => (range.selectNodeContents(node), range.getBoundingClientRect())).reduce(around);
        // Letters do not fill the height of their line.
        const slack = Math.min(fontSize(el) * 0.2, box.height / 4);
        return [...made, { el, box: rect(box.left, box.top + slack, box.right, box.bottom - slack), text: join(lines), control }];
      });

    /** What shows of a thing to press or read. Says so when a box that does not scroll hides the rest, or when it runs out of its card. */
    const shown = (mark: Mark): Mark[] => {
      let { box } = mark;
      // What is placed by hand may hang over an edge, and only the box it is placed in can clip it.
      let hung = !mark.text && css(mark.el).position === 'absolute';
      let loose = hung;
      for (let p = mark.text ? mark.el : mark.el.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = css(p);
        if (loose && s.position === 'static' && s.transform === 'none') continue;
        const [r, x, y] = [boxOf(p), s.overflowX !== 'visible', s.overflowY !== 'visible'];
        const out = Math.round(Math.max(r.left - box.left, box.right - r.right));
        if (out > 2 && !x && !hung && framed(p)) {
          add('sticks-out', mark.el, mark.box, `${out}px of it is outside ${name(p)}`);
          break;
        }
        const inside = both(box, rect(x ? r.left : -1e6, y ? r.top : -1e6, x ? r.right : 1e6, y ? r.bottom : 1e6));
        if (inside.width < 2 || inside.height < 2) return [];
        const cut = Math.max(/hidden|clip/.test(s.overflowX) ? box.width - inside.width : 0, /hidden|clip/.test(s.overflowY) ? box.height - inside.height : 0);
        box = inside;
        // Dots say that there is more.
        if (cut >= 3 && s.textOverflow !== 'ellipsis' && s.webkitLineClamp === 'none') {
          add('cut-off', mark.el, mark.box, `${Math.round(cut)}px of it is hidden`);
          break;
        }
        if (s.position === 'fixed') break;
        loose = s.position === 'absolute';
        hung ||= loose;
      }
      return [{ ...mark, box }];
    };
    const seen = () => marks().filter(({ el, text, control }) => text || el === control || (control && !solids.has(control))).flatMap(shown);

    // Something to press or read that lies under something else.
    const lies: { el: Element; lid: Element; part: DOMRect; text: string; pair: string }[] = [];
    const covered = (stuck: (y: number) => boolean) => {
      for (const { el, box, text, control } of seen()) {
        const label = el.closest('label');
        for (const [u, v] of [[0.5, 0.5], [0, 0.5], [1, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]]) {
          const y = box.top + 3 + v * (box.height - 6);
          const stack = above(el, box.left + 3 + u * (box.width - 6), y);
          const lid = stack.at(-1);
          if (!lid || control?.contains(lid) || !stack.some((e) => solid(e) || texts(e).length)) continue;
          // A name lies on its own field, and a dialog on the page.
          if (label?.contains(lid) || (label?.control && lid.contains(label.control)) || lid.closest(DIALOG) || lid.querySelector(DIALOG)) continue;
          // What lies under a bar that stays put may still scroll clear of it.
          const [bar, own] = [layer(stack[0], /fixed|sticky/), layer(el, /fixed/)];
          if (bar && bar !== own && (!own || own.contains(bar)) && !stuck(y)) continue;
          // A small thing that sits whole inside a bigger one belongs there: a clear button in a field.
          const part = both(box, boxOf(lid));
          if (size(boxOf(lid)) < size(box) && size(boxOf(lid)) < size(part) * 1.05) continue;
          lies.push({ el, lid, part, text, pair: kind(el, 1) + kind(lid, 1) });
          break;
        }
      }
    };
    if (!whole) covered(() => false);
    else {
      // The whole page, a screen at a time. Only at its two ends can nothing more scroll clear.
      const [start, last] = [scrollY, Math.max(0, document.documentElement.scrollHeight - height)];
      const stops = Array.from({ length: Math.min(8, Math.ceil(last / height)) }, (_, i) => i * height);
      for (const top of [...stops, last]) {
        scrollTo({ top, behavior: 'instant' });
        covered((y) => (top === 0 && y < height / 2) || (top === last && y > height / 2));
      }
      scrollTo({ top: start, behavior: 'instant' });
    }
    // Three lids alike that hide no words were made so: the black keys of a piano.
    for (const { el, lid, part, text, pair } of lies)
      if (text || new Set(lies.filter((other) => other.pair === pair).map((other) => other.lid)).size < 3)
        add('covers', el, part, `${name(lid)} lies over ${shape(part).slice(2).join(' by ')}px of it`);

    // What the eye sees of each element: its own box if that has ink, else all the ink in it.
    const inks = new Map<Element, DOMRect>();
    for (const { el, box, text } of marks())
      for (let p: Element | null = el; p && root.contains(p) && !(solids.has(p) && (text || p !== el)); p = p.parentElement)
        inks.set(p, inks.has(p) ? around(inks.get(p)!, box) : box);
    // Neighbours that almost line up: near enough to look meant, far enough to look wrong.
    const near = (d: number) => Math.abs(d) >= 1.5 && Math.abs(d) <= 8;
    const tilted = (el: Element) => !/^(none|matrix\([^,]+, 0,.*)$/.test(css(el).transform);
    for (const parent of [root, ...all]) {
      if (parent.closest('svg, p, [contenteditable="true"]')) continue;
      const kids = [...parent.children].filter((el) => inks.has(el) && !/absolute|fixed/.test(css(el).position) && !tilted(el));
      let lastOff = 0;
      kids.slice(1).forEach((b, i) => {
        const a = kids[i];
        const [one, two] = [inks.get(a)!, inks.get(b)!];
        const [gap, pair] = [two.left - one.right, around(one, two)];
        if (both(one, two).height > Math.min(one.height, two.height) / 2 && gap >= -1 && gap < 32 && pair.height < 80) {
          const off = midY(two) - midY(one);
          // Words of two sizes share a baseline, not a middle. Two boxes may share a top or a bottom.
          const sizes = Math.abs(one.height - two.height) > 1 && [a, b].every((el) => !solids.has(el) && words(el));
          const edge = solids.has(a) && solids.has(b) && Math.min(Math.abs(one.top - two.top), Math.abs(one.bottom - two.bottom)) < 1.5;
          if (near(off) && !sizes && !edge) add('out-of-line', b, pair, `sits ${Math.abs(off).toFixed(1)}px ${off > 0 ? 'below' : 'above'} the middle of ${name(a)}`);
        } else if (two.top >= one.bottom - 1 && both(one, two).width > 0) {
          const off = two.left - one.left;
          const centred = Math.abs(one.right - two.right) < 1.5 || Math.abs(midX(one) - midX(two)) < 1.5;
          if (near(off) && Math.abs(off) >= 3 && !centred && Math.abs(off + lastOff) >= 1)
            add('uneven-edge', b, pair, `starts ${Math.abs(off).toFixed(1)}px ${off > 0 ? 'right' : 'left'} of ${name(a)} above it`);
          lastOff = off;
        }
      });
    }

    // A framed box that fills most of another framed box.
    const boxes = all.filter((el) => boxOf(el).width > 100 && boxOf(el).height > 56 && !el.closest(`${CONTROL}, fieldset`) && framed(el));
    for (const el of boxes) {
      const outer = boxes.filter((other) => other !== el && other.contains(el)).at(-1);
      if (outer && boxOf(el).width > boxOf(outer).width * 0.6) add('box-in-box', el, boxOf(el), `framed, inside the framed ${name(outer)}`);
    }

    const read = seen().filter(({ text }) => text);
    const said = new Map<string, Mark>();
    for (const mark of read) {
      const first = said.get(mark.text);
      if (!first) said.set(mark.text, mark);
      else if (mark.text.split(' ').length > 2 && kind(first.el) !== kind(mark.el)) add('said-twice', mark.el, mark.box, `also at ${shape(first.box).slice(0, 2).join(',')}`);
    }
    const small = read.filter(({ el }) => fontSize(el) < 12);
    if (small.length) add('small-text', small[0].el, small[0].box, `${fontSize(small[0].el)}px, and ${small.length - 1} more texts under 12px`);

    for (const el of andRoot) {
      const s = css(el);
      // A scrollbar for next to nothing, or a panel that slides sideways.
      const [wide, tall] = [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight];
      if (/auto|scroll/.test(s.overflowX) && wide > 3 && (wide <= 24 || el === root)) {
        const cause = [...el.querySelectorAll('*')].filter((e) => e.scrollWidth - e.clientWidth >= wide || boxOf(e).right > boxOf(el).right + 2).at(-1);
        add('stray-scroll', el, boxOf(el), `scrolls sideways by ${wide}px${cause ? `, for ${name(cause)}` : ''}`);
      }
      if (/auto|scroll/.test(s.overflowY) && tall > 3 && tall <= 24) add('stray-scroll', el, boxOf(el), `scrolls up and down by only ${tall}px`);
      if (!(el instanceof SVGSVGElement) || el.clientWidth < 100 || s.overflow === 'visible') continue;
      const [art, view] = [el.getBBox(), el.viewBox.baseVal];
      const past = art.x + art.width - (view.width ? view.x + view.width : el.clientWidth);
      if (past >= 3) add('cut-off', el, boxOf(el), `the drawing runs ${Math.round(past)}px past its right edge`);
    }
    if (!whole) return found;

    // A toolbar that wrapped badly: one control alone on a row, or a row pushed to the right.
    const controls = all.filter((el) => el.matches(CONTROL) && !el.parentElement!.closest(CONTROL)).sort((a, b) => boxOf(a).top - boxOf(b).top);
    for (const bar of all) {
      const [r, { display }] = [boxOf(bar), css(bar)];
      if (!/flex|grid/.test(display) || r.height > 300 || r.width < width / 2) continue;
      const rows: Element[][] = [];
      for (const el of controls.filter((c) => bar.contains(c))) {
        if (rows.length && boxOf(el).top < Math.max(...rows.at(-1)!.map((c) => boxOf(c).bottom)) - 2) rows.at(-1)!.push(el);
        else rows.push([el]);
      }
      if (rows.flat().length < 3 || rows.every((row) => row.length < 2)) continue;
      rows.slice(1).forEach((row, i) => {
        const room = Math.round(Math.min(...row.map((el) => boxOf(el).left)) - r.left);
        const grid = display.includes('grid') && rows[0].some((el) => el.classList[0] === row[0].classList[0]);
        const alone = row.length === 1 && rows[i].length > 1 && boxOf(row[0]).width < r.width / 2 && !row[0].matches('[type="range"], [role="slider"]');
        if (alone && !grid) add('ragged-row', row[0], boxOf(row[0]), 'alone on a row of its toolbar');
        else if (row.length > 1 && room > r.width * 0.4) add('ragged-row', row[0], boxOf(row[0]), `its row of the toolbar starts ${room}px in`);
      });
    }

    // What a phone can spare: docs/RESPONSIVE_DESIGN.md § Rank first, then lay out.
    if (width >= 640 && height >= 500) return found;
    const bars = all.filter((el) => /sticky|fixed/.test(css(el).position) && boxOf(el).width > width * 0.8 && boxOf(el).height < height * 0.6);
    for (const bar of bars.filter((el) => !bars.some((other) => other !== el && other.contains(el)))) {
      const [tall, count] = [Math.round(boxOf(bar).height), controls.filter((el) => bar.contains(el)).length];
      const sizes = new Set(read.filter(({ el }) => bar.contains(el)).map(({ el }) => Math.round(fontSize(el)))).size;
      const over = [tall > (height < 500 ? 64 : 120) && `${tall}px tall`, count > 9 && `${count} controls`, sizes > 3 && `${sizes} text sizes`].filter(Boolean);
      if (count && over.length) add('heavy-bar', bar, boxOf(bar), `it stays on screen with ${over.join(', ')}`);
    }
    const left = Math.min(...controls.map((el) => boxOf(el).left).filter((x) => x >= 0));
    const nearest = controls.find((el) => boxOf(el).left === left);
    if (nearest && left > 24 && Math.abs(midX(boxOf(nearest)) - width / 2) > 2) add('wide-gutter', nearest, boxOf(nearest), `nothing to press is nearer the left edge than ${Math.round(left)}px`);
    return found;
  }

  // What a press did.
  let button: Element | null = null;
  let rival: Element | null = null;
  let was = new Map<Element, DOMRect>();
  let wasY = 0;
  const panels: Element[] = [];
  const boxesNow = () => {
    const kept = everything().filter((el) => !el.closest('.MuiTouchRipple-root, [role="tooltip"], script, style, svg *') && boxOf(el).width && drawn(el));
    return new Map(kept.map((el) => [el, boxOf(el)] as const));
  };
  const listed = (selector?: string) => {
    const modal = selector ? null : [...document.querySelectorAll('[aria-modal="true"], dialog[open]')].filter(visible).at(-1);
    return [...document.querySelectorAll(`${selector ?? 'body'} :is(${PRESS})`)]
      .filter((el) => visible(el) && !el.matches(`input, select, a[href], ${SPENT}`) && !el.parentElement!.closest(PRESS))
      .map((el) => ({ el, key: `${kind(el)} ${name(el)}`.replace(/\d+/g, '#'), name: name(el), opens: el.matches(OPENS), behind: Boolean(modal && !modal.contains(el)), spent: chosen(el) }))
      .sort((a, b) => Number(a.spent) - Number(b.spent));
  };
  /** The others of its set that can be pressed. */
  const others = (el: Element) => [...(el.parentElement?.children ?? [])].filter((other) => other !== el && kind(other, 1) === kind(el, 1) && !other.matches(SPENT));
  /** It looks unlike the rest of its set, so it may be the chosen one. Choosing that again does nothing. */
  const chosen = (el: Element) => {
    const paint = (one: Element) => [css(one).color, css(one).backgroundColor, css(one).borderColor, css(one).fontWeight].join();
    return others(el).length > 1 && !others(el).map(paint).includes(paint(el));
  };
  /** Mark a panel for the helpers to measure, and say how much of it the screen cuts off. */
  const panelAt = (el: Element | null | undefined, floats: string) => {
    document.querySelector('[data-look-panel]')?.removeAttribute('data-look-panel');
    if (!el) return null;
    el.setAttribute('data-look-panel', '');
    const [box, { right, bottom }] = [boxOf(el), screen()];
    const past = Math.max(0, -box.left, box.right - right, ...(floats === 'fixed' ? [-box.top, box.bottom - bottom] : []));
    return { name: name(el), box: shape(box), past: Math.round(past), floats };
  };

  const look = {
    faults,
    /** What can be pressed, one of each kind. */
    controls: (selector?: string) => {
      const some = listed(selector);
      return some.filter(({ key }, i) => some.findIndex((c) => c.key === key) === i).map(({ key, name: called, opens, behind, spent }) => ({ key, name: called, opens, behind, spent }));
    },
    /** Find a control again, after a reload too: where to press it, and what lies over it there. */
    aim: (key: string) => {
      const el = (button = listed().find((c) => c.key === key)?.el ?? null);
      if (!el) return null;
      const over = () => {
        const [x, y] = [midX(boxOf(el)), midY(boxOf(el))];
        const lid = above(el, x, y).at(-1);
        return lid ? `${name(lid)} lies over it` : document.elementsFromPoint(x, y).some((e) => el.contains(e)) ? null : 'no scroll brings it into view';
      };
      if (over()) el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const box = shape(boxOf(el));
      // The picture of the page starts at its top. Panels and fixed bars stay where the screen shows them.
      const stays = layer(el, /fixed/) || el.closest('[data-look-panel]');
      const place = [box[0], box[1] + (stays ? 0 : Math.round(scrollY)), box[2], box[3]];
      return { x: midX(boxOf(el)), y: midY(boxOf(el)), box, place, over: over(), icon: !words(el) };
    },
    before: () => {
      was = boxesNow();
      wasY = scrollY;
    },
    after: () => {
      const now = boxesNow();
      const fresh = [...now.keys()].filter((el) => !was.has(el));
      const holds = (el: Element) => fresh.filter((f) => el.contains(f) && (f.matches(CONTROL) || texts(f).length)).length;
      const [top] = fresh.filter((el) => !fresh.includes(el.parentElement!)).sort((a, b) => holds(b) - holds(a));
      const most = top ? holds(top) : 0;
      // What is new and holds the most. Step in from the wrapper that fills the screen to the panel a person sees.
      let panel: Element | null = null;
      let floats = '';
      for (let el: Element | undefined = most ? top : undefined; el; el = [...el.children].find((c) => holds(c) === most)) {
        floats ||= /fixed|absolute/.exec(css(el).position)?.[0] ?? '';
        if (solid(el)) panel = el;
        if (panel && size(boxOf(panel)) < size(screen()) * 0.97) break;
      }
      // A section that unfolds in place needs no frame of its own.
      const unfolds = button?.matches('summary, [aria-expanded="true"]');
      if (unfolds && most) panel ??= top;
      if (panel && (floats || unfolds) && !panels.includes(panel)) panels.push(panel);
      const opened = panelAt(panel, floats);

      // Under a panel nothing should move. Otherwise nothing should slide along the row of the pressed control.
      const from = button && was.get(button);
      const row = button?.parentElement?.parentElement;
      // Both edges have to go the same way: to grow is not to move.
      const went = (one: number, two: number) => (one * two > 0 ? Math.min(Math.abs(one), Math.abs(two)) : 0);
      const moved = [...was].flatMap(([el, box]) => {
        const to = now.get(el);
        if (!to || !(el.matches(CONTROL) || texts(el).length)) return [];
        const [x, y] = [went(to.left - box.left, to.right - box.right), went(to.top - box.top, to.bottom - box.bottom)];
        const jumps = opened?.floats ? !panel!.contains(el) && Math.max(x, y) >= 2 : from && row?.contains(el) && both(from, box).height > 0 && x >= 10 && y < 2;
        return jumps ? [{ name: name(el), by: Math.round(Math.max(x, y)) }] : [];
      });
      const scrolled = Math.round(Math.abs(scrollY - wasY));
      if (opened?.floats && scrolled > 3) moved.push({ name: 'the page', by: scrolled });
      return { opened, moved: moved.sort((a, b) => b.by - a.by)[0] ?? null, from: button && boxOf(button).width ? shape(boxOf(button)) : null };
    },
    /** Where to press another of the button's set, if one is in view and not to be left alone. */
    rival: (leaveAlone: string) => {
      const free = (el: Element) => !new RegExp(leaveAlone, 'i').test(name(el)) && el.contains(document.elementFromPoint(midX(boxOf(el)), midY(boxOf(el))));
      rival = others(button!).find(free) ?? null;
      return rival && { x: midX(boxOf(rival)), y: midY(boxOf(rival)) };
    },
    /** Whether that chose it in the button's place, or shut the panel. A main button only looks chosen, and goes on doing so. */
    replaced: () => Boolean(rival && (!visible(rival) || (chosen(rival) && !chosen(button!)))),
    /** The newest tooltip on screen, if there is one. */
    tip: () => panelAt([...document.querySelectorAll('[role="tooltip"]')].filter((el) => [el, ...el.querySelectorAll('*')].some((e) => texts(e).length && visible(e))).at(-1), 'fixed'),
    /** How many of the panels that came up are still on screen. One under another is hidden from screen readers only. */
    open: () => panels.filter((el) => el.isConnected && drawn(el) && boxOf(el).width).length,
    describe: (selector: string) => {
      const el = document.querySelector(selector);
      return el && { name: name(el), box: shape(boxOf(el)) };
    },
    layout: () => [...boxesNow()].map(([el, box]) => `${join(texts(el))} ${shape(box).join()}`).join(' '),
  };
  Object.assign(window, { look });
  return look;
}
