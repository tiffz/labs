/**
 * Proof that each rule in polishHeuristic.ts can fail, and passes the same control done well. The
 * phone floor runs these rules on every app, where all of them report nothing.
 */
import { test, expect } from '../labsTest';
import { runPolishHeuristicInBrowser } from '../helpers/polishHeuristic';

const STYLE = `<style>
  body { font: 16px Georgia, serif; }
  button, select, input { font: inherit; box-sizing: border-box; height: 40px; border: 1px solid #333; background: #fff; }
  select { appearance: none; }
  .row { display: flex; gap: 8px; margin: 40px 0; align-items: center; }
  .menu { display: inline-flex; align-items: center; gap: 6px; }
</style>`;
const ARROW =
  '<svg class="labs-disclosure-chevron" width="12" height="12" viewBox="0 0 12 12"><path d="M1 3.5h10L6 8.5z"/></svg>';

const CASES: { rule: string; bad: string; good: string }[] = [
  {
    rule: 'arrow-not-shared',
    bad: '<select style="appearance: auto"><option>4/4</option></select>',
    good: '<select><option>4/4</option></select>',
  },
  {
    rule: 'arrow-not-shared',
    bad: '<button class="menu" aria-haspopup="menu">Key <span>▾</span></button>',
    good: `<button class="menu" aria-haspopup="menu">Key ${ARROW}</button>`,
  },
  {
    rule: 'arrow-not-shared',
    bad: '<button class="menu" aria-haspopup="menu">Key <span>expand_more</span></button>',
    good: '<button class="menu" aria-haspopup="menu">Key <span>music_note</span></button>',
  },
  {
    rule: 'arrow-not-shared',
    bad: '<button class="menu" aria-expanded="false">Note palette <span>expand_less</span></button>',
    good: `<button class="menu" aria-expanded="false">Note palette ${ARROW}</button>`,
  },
  {
    rule: 'arrow-not-shared',
    bad: '<button class="menu" aria-haspopup="menu">Key <svg data-testid="ExpandMoreIcon"></svg></button>',
    good: '<button class="menu" aria-haspopup="menu">Key <svg data-testid="MoreHorizIcon"></svg></button>',
  },
  {
    rule: 'arrow-off-centre',
    bad: `<button class="menu" aria-haspopup="menu" style="padding-bottom: 8px">Key ${ARROW}</button>`,
    good: `<button class="menu" aria-haspopup="menu">Key ${ARROW}</button>`,
  },
  {
    rule: 'arrow-touches-text',
    bad: `<button class="menu" aria-haspopup="menu" style="gap: 0">Key${ARROW}</button>`,
    good: `<button class="menu" aria-haspopup="menu">Key${ARROW}</button>`,
  },
  {
    rule: 'number-cut-off',
    bad: '<input value="100" style="width: 30px; padding: 0 6px">',
    good: '<input value="100" style="width: 60px; padding: 0 6px">',
  },
  {
    rule: 'wrong-font',
    bad: '<button style="font-family: Arial">Export</button>',
    good: '<button>Export</button>',
  },
  {
    rule: 'uneven-row',
    bad: '<button>Play</button><button style="height: 36px">Export</button>',
    good: '<button>Play</button><button style="height: 40px">Export</button>',
  },
  {
    // A button inside a split button: the frame is what lines up with its neighbour.
    rule: 'uneven-row',
    bad: '<button>Play</button><div style="display: flex; border: 1px solid; height: 44px"><button style="border: 0; height: 100%">Mode</button></div>',
    good: '<button>Play</button><div style="display: flex; border: 1px solid; height: 40px; box-sizing: border-box"><button style="border: 0; height: 100%">Mode</button></div>',
  },
];

test('every polish rule catches its fault and passes the control done well', async ({
  page,
}) => {
  for (const { rule, bad, good } of CASES) {
    await page.setContent(`${STYLE}<div class="row">${bad}</div>`);
    const faults = await page.evaluate(runPolishHeuristicInBrowser);
    expect(
      faults.map((fault) => fault.rule),
      bad
    ).toEqual([rule]);

    await page.setContent(`${STYLE}<div class="row">${good}</div>`);
    expect(await page.evaluate(runPolishHeuristicInBrowser), good).toEqual([]);
  }
});
