/**
 * Proof that each check `npm run look` adds (e2e/helpers/lookInPage.ts) can fail, and passes the same
 * thing done well. The checks it borrows have their own tests. The last test runs the whole command.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { test, expect } from '../labsTest';
import { installLook } from '../helpers/lookInPage';

const STYLE = `<style>
  body { font: 16px Georgia, serif; margin: 16px; }
  button, input { font: inherit; box-sizing: border-box; height: 40px; border: 1px solid #333; background: #fff; }
  .row { display: flex; gap: 8px; align-items: center; }
  .card { border: 1px solid #333; padding: 16px; background: #fff; }
  .scroll { height: 100px; overflow: auto; }
  .bar { position: fixed; left: 0; right: 0; bottom: 0; background: #eee; }
</style>`;
const PLAY = '<button>Play</button>';
/** White keys with this many black keys laid over them. */
const piano = (black: number) =>
  `<div class="row" style="position: relative; gap: 0">${'<button style="width: 40px; height: 100px"></button>'.repeat(4)}${[
    30, 70, 110,
  ]
    .slice(0, black)
    .map(
      (x) =>
        `<button class="black" style="position: absolute; top: 0; left: ${x}px; width: 20px"></button>`
    )
    .join('')}</div>`;

const CASES: { rule: string; bad: string; good: string }[] = [
  {
    rule: 'cut-off',
    bad: '<div style="width: 90px; overflow: hidden"><button style="width: 120px">Export</button></div>',
    good: '<div style="width: 90px; overflow: auto"><button style="width: 120px">Export</button></div>',
  },
  {
    // The words of a menu item, half hidden by the item's own height.
    rule: 'cut-off',
    bad: '<div style="width: 120px; height: 24px; overflow: hidden">Lock from randomizing</div>',
    good: '<div style="width: 120px; height: 48px; overflow: hidden">Lock from randomizing</div>',
  },
  {
    // A score wider than the drawing that holds it.
    rule: 'cut-off',
    bad: '<svg width="200" height="60"><rect width="240" height="40"/></svg>',
    good: '<svg width="260" height="60"><rect width="240" height="40"/></svg>',
  },
  {
    rule: 'sticks-out',
    bad: '<div class="card" style="width: 100px; padding: 0"><button style="width: 150px">Export</button></div>',
    good: '<div class="card" style="width: 100px; padding: 0"><button style="width: 90px">Export</button></div>',
  },
  {
    rule: 'covers',
    bad: `<div class="row">${PLAY}<button style="margin-left: -24px">Stop</button></div>`,
    good: `<div class="row">${PLAY}<button>Stop</button></div>`,
  },
  {
    // Two bars that both stay put: no scroll can uncover the button.
    rule: 'covers',
    bad: `<div class="bar">${PLAY}</div><div class="bar">We use cookies here</div>`,
    good: `<div class="bar" style="bottom: 60px">${PLAY}</div><div class="bar">We use cookies here</div>`,
  },
  {
    // Words that let presses through, under a button.
    rule: 'covers',
    bad: `<p style="pointer-events: none">Drag to turn it</p><div style="position: fixed; top: 10px">${PLAY}</div>`,
    good: `<p style="pointer-events: none">Drag to turn it</p><div style="position: fixed; top: 90px">${PLAY}</div>`,
  },
  {
    // The end of a page has to scroll clear of a bar.
    rule: 'covers',
    bad: `<div style="height: 900px"></div>${PLAY}<div class="bar">We use cookies here<br>and here<br>and here</div>`,
    good: `<div style="height: 900px"></div>${PLAY}<div style="height: 90px"></div><div class="bar">We use cookies here<br>and here<br>and here</div>`,
  },
  {
    // A blank sheet hides as much as one with words on it.
    rule: 'covers',
    bad: '<div style="height: 900px"></div><p>Maqsum</p><div class="bar" style="height: 60px"></div>',
    good: '<div style="height: 900px"></div><p style="margin-bottom: 70px">Maqsum</p><div class="bar" style="height: 60px"></div>',
  },
  {
    // A clear button belongs inside its field.
    rule: 'covers',
    bad: '<div style="position: relative"><input value="Search"><button style="position: absolute; left: 150px; width: 90px">Clear</button></div>',
    good: '<div style="position: relative"><input value="Search"><button style="position: absolute; left: 100px; width: 40px">x</button></div>',
  },
  {
    // The same overlap three times over was made so.
    rule: 'covers',
    bad: piano(1),
    good: piano(3),
  },
  {
    rule: 'out-of-line',
    bad: `<div class="row">${PLAY}<button style="position: relative; top: 2px">Stop</button></div>`,
    good: `<div class="row">${PLAY}<button>Stop</button></div>`,
  },
  {
    // An icon beside its words. Words of two sizes share a baseline, not a middle.
    rule: 'out-of-line',
    bad: '<div class="row"><svg width="20" height="20" style="position: relative; top: -3px"></svg><span>Export</span></div>',
    good: '<div class="row" style="align-items: baseline"><b style="font-size: 26px">100</b><span>bpm</span></div>',
  },
  {
    rule: 'uneven-edge',
    bad: '<div class="card" style="margin-left: 4px; width: 250px">Verse</div><div class="card" style="width: 150px">Chorus</div>',
    good: '<div class="card" style="width: 250px">Verse</div><div class="card" style="width: 150px">Chorus</div>',
  },
  {
    // A card that is tilted on purpose.
    rule: 'uneven-edge',
    bad: '<div class="card" style="margin-left: 5px; width: 250px">Verse</div><div class="card" style="width: 150px">Chorus</div>',
    good: '<div class="card" style="width: 200px; height: 200px; transform: rotate(-2deg)">Verse</div><div class="card" style="width: 150px">Chorus</div>',
  },
  {
    rule: 'box-in-box',
    bad: '<div class="card"><div class="card">Verse<br>Chorus</div></div>',
    good: '<div class="card"><div>Verse<br>Chorus</div></div>',
  },
  {
    rule: 'said-twice',
    bad: '<h2>Pick a song to practice</h2><p>Pick a song to practice</p>',
    good: '<h2>Pick a song to practice</h2><p>Slow it down</p><p>Slow it down</p>',
  },
  {
    rule: 'stray-scroll',
    bad: '<div class="scroll"><div style="height: 106px">Verse</div></div>',
    good: '<div class="scroll"><div style="height: 206px">Verse</div></div><div class="scroll">Chorus</div>',
  },
  {
    rule: 'small-text',
    bad: '<p style="font-size: 10px">Credits</p>',
    good: '<p style="font-size: 12px">Credits</p>',
  },
  {
    rule: 'ragged-row',
    bad: `<div class="row" style="flex-wrap: wrap; width: 330px">${'<button style="width: 100px">Play</button>'.repeat(4)}</div>`,
    good: `<div class="row" style="flex-wrap: wrap; width: 330px">${'<button style="width: 100px">Play</button>'.repeat(6)}</div>`,
  },
  {
    rule: 'heavy-bar',
    bad: `<div class="bar" style="height: 130px">${PLAY}</div>`,
    good: `<div class="bar" style="height: 60px">${PLAY}</div>`,
  },
  {
    rule: 'wide-gutter',
    bad: `<div style="padding: 0 24px">${PLAY}</div>`,
    good: PLAY,
  },
  {
    // A page that is centred has no gutter to measure.
    rule: 'wide-gutter',
    bad: `<div style="padding: 0 40px">${PLAY}</div>`,
    good: `<div style="text-align: center">${PLAY}</div>`,
  },
];

for (const { rule, bad, good } of CASES) {
  test(`look calls this ${rule}: ${bad.slice(0, 110)}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    const faults = async (html: string) => {
      await page.setContent(`<!DOCTYPE html>${STYLE}${html}`);
      await page.evaluate(installLook);
      return page.evaluate(() => window.look.faults());
    };
    expect([...new Set((await faults(bad)).map((f) => f.rule))]).toEqual([
      rule,
    ]);
    expect(await faults(good), 'the same thing done well').toEqual([]);
  });
}

/** Press the first button and say what changed. */
const PRESSES: {
  what: string;
  html: string;
  change: Record<string, unknown>;
}[] = [
  {
    what: 'nothing in a button that does nothing',
    html: PLAY,
    change: { opened: null, moved: null },
  },
  {
    what: 'a menu that lies over the page',
    html: `<button aria-haspopup="menu" onclick="menu.hidden = false">Key</button><p>Verse</p>
      <div id="menu" hidden class="card" style="position: absolute; top: 60px"><button>C major</button></div>`,
    change: { moved: null, opened: { floats: 'absolute', past: 0 } },
  },
  {
    // It was in the page all along, shut away past the edge.
    what: 'a drawer that slides in',
    html: `<button aria-expanded="false" onclick="drawer.style.left = 0">Menu</button>
      <div id="drawer" class="card" style="position: fixed; top: 80px; left: -300px; width: 200px"><button>Close</button></div>`,
    change: { moved: null, opened: { floats: 'fixed', past: 0 } },
  },
  {
    what: 'a menu that runs off the screen',
    html: `<button aria-haspopup="menu" onclick="menu.hidden = false">Key</button>
      <div id="menu" hidden class="card" style="position: absolute; left: 300px; width: 200px">C major</div>`,
    change: { opened: { floats: 'absolute', past: 144 } },
  },
  {
    what: 'a menu that pushes the page about',
    html: `<button aria-haspopup="menu" onclick="menu.hidden = false; verse.style.marginTop = '30px'">Key</button><p id="verse">Verse</p>
      <div id="menu" hidden class="card" style="position: absolute; top: 200px">C major</div>`,
    change: { opened: { floats: 'absolute' }, moved: { name: 'p "Verse"', by: 14 } },
  },
  {
    what: 'a label that grows and shoves its neighbour along',
    html: `<div class="row"><button onclick="this.textContent = 'Stop the song'">Play</button><button>Save</button></div>`,
    change: { opened: null, moved: { name: 'button "Save"' } },
  },
];

for (const { what, html, change } of PRESSES) {
  test(`look sees ${what}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await page.setContent(`<!DOCTYPE html>${STYLE}${html}`);
    await page.evaluate(installLook);
    await page.evaluate(() => {
      window.look.aim(window.look.controls()[0].key);
      window.look.before();
    });
    await page.getByRole('button').first().click();
    expect(await page.evaluate(() => window.look.after())).toMatchObject(
      change
    );
  });
}

test('look does not try what lies behind a dialog', async ({ page }) => {
  await page.setContent(
    `<!DOCTYPE html>${STYLE}${PLAY}<div role="dialog" aria-modal="true" class="card"><button>Close</button></div>`
  );
  await page.evaluate(installLook);
  expect(await page.evaluate(() => window.look.controls())).toMatchObject([
    { name: 'button "Play"', behind: true },
    { name: 'button "Close"', behind: false },
  ]);
});

test('look presses the control it names, not the one already chosen', async ({
  page,
}) => {
  await page.setContent(
    `<!DOCTYPE html>${STYLE}<div class="row"><button style="background: gold">2/4</button><button>3/4</button><button>4/4</button></div>`
  );
  await page.evaluate(installLook);
  const [control, ...rest] = await page.evaluate(() => window.look.controls());
  expect(control).toMatchObject({ name: 'button "3/4"', spent: false });
  expect(rest, 'one of each kind').toEqual([]);
  const { x } = (await page.getByText('3/4').boundingBox())!;
  const spot = await page.evaluate((key) => window.look.aim(key), control.key);
  expect(spot!.box[0]).toBe(Math.round(x));
});

test('look tries a button that looks unlike its neighbours, but last', async ({
  page,
}) => {
  await page.setContent(
    `<!DOCTYPE html>${STYLE}<div class="row"><button style="border: 0">Import</button><button>Verse</button><button>Chorus</button></div>`
  );
  await page.evaluate(installLook);
  expect(await page.evaluate(() => window.look.controls())).toMatchObject([
    { name: 'button "Verse"', spent: false },
    { name: 'button "Chorus"', spent: false },
    { name: 'button "Import"', spent: true },
  ]);
});

test('look scrolls to a control that its list half hides', async ({ page }) => {
  await page.setContent(
    `<!DOCTYPE html>${STYLE}<div class="scroll">${PLAY}<div style="height: 50px"></div><button>Square wave</button></div><p>Credits</p>`
  );
  await page.evaluate(installLook);
  const spot = await page.evaluate(() =>
    window.look.aim(window.look.controls()[1].key)
  );
  expect(spot!.over).toBeNull();
  await page.mouse.click(spot!.x, spot!.y);
  await expect(page.getByText('Square wave')).toBeFocused();
});

/**
 * What has made a dead button look alive: a tooltip that is slow to come, a rise under the pointer, a tune that
 * plays on, looks that pass for the chosen one of a set. And what looks dead or shut and is not: that chosen one, a guide
 * that a press closes.
 */
const TRAPS = `<!DOCTYPE html>${STYLE}<style>button:hover { transform: translateY(-1px) } .foot { position: absolute; bottom: 8px; margin: 0 }</style>
  <p><button onclick="tune(); setInterval(tune, 600)">Play</button></p>
  <p><button onmouseenter="this.wait = setTimeout(() => tip.hidden = false, 350)" onmouseleave="clearTimeout(this.wait); tip.hidden = true" onblur="tip.hidden = true" aria-label="Dead"><svg width="20" height="20"></svg></button></p>
  <p><button onclick="this.style.background = 'gold'">Save</button></p>
  <p><button onclick="beep()">Tap</button></p>
  <p><button onclick="setTimeout(() => late.hidden = false, 350)">Sounds</button></p>
  <p>${['Major', 'Minor', 'Blues', 'Dorian'].map((key, i) => `<button onclick="for (const b of this.parentElement.children) b.style.background = b === this ? 'gold' : ''"${['style="background: gold"', 'disabled'][i] ?? ''}>${key}</button>`).join('')}</p>
  <p><button onclick="console.error('Deleted')">Delete</button><button onclick="beep()">Undo</button><button onclick="beep()">Redo</button><button style="background: gold">Export</button></p>
  <p onmouseenter="guide.hidden = false" onmouseleave="guide.hidden = true" style="width: 60px"><button aria-expanded="false" onclick="guide.hidden = !guide.hidden">Help</button></p>
  <div id="guide" hidden class="card" style="position: absolute; left: 120px; top: 380px"><div style="width: 60px; overflow: hidden; white-space: nowrap">Dum, tak and ka</div></div>
  <p class="foot">Credits</p><p class="foot" style="left: 300px">Licenses</p><div class="bar" style="height: 60px"></div>
  <div id="tip" role="tooltip" hidden style="position: absolute; left: 90px; top: 60px; width: 60px; overflow: hidden; white-space: nowrap">It does nothing</div>
  <div id="late" hidden class="card" style="position: absolute; left: 120px; top: 150px"><button onclick="this.textContent = 'Grand'">Piano</button>
    <p><button style="background: gold">Soft</button><button onclick="late.hidden = true">Loud</button><button onclick="late.hidden = true">Full</button></p>
    <div style="width: 60px; overflow: hidden; white-space: nowrap">Sampled from a grand</div></div>
  <script>
    const audio = new AudioContext();
    const beep = (after = 0) => { const note = audio.createOscillator(); note.connect(audio.destination); note.start(audio.currentTime + after); note.stop(audio.currentTime + after + 0.05); };
    const tune = () => [0, 0.2, 0.4].forEach(beep);
    onkeydown = ({ key }) => key === 'Escape' && (late.hidden = true);
  </script>`;

test('the command names the dead buttons and no live one, and opens a panel that no markup tells of', async () => {
  test.setTimeout(90_000);
  const file = test.info().outputPath('traps.html');
  fs.writeFileSync(file, TRAPS);
  const { stdout } = await promisify(execFile)(
    path.resolve('node_modules/.bin/tsx'),
    [
      'scripts/look.mjs',
      pathToFileURL(file).href,
      ...['--widths', '1000,1400'],
      ...['--out', path.dirname(file)],
    ]
  );
  const faults = stdout.split('\n').filter((line) => /^ *\d+ /.test(line));
  expect(faults.filter((line) => line.includes('does-nothing'))).toEqual([
    expect.stringContaining('button "Dead"'),
    expect.stringContaining('button "Export"'),
  ]);
  const cut = faults.filter((line) => line.includes('cut-off'));
  expect(cut.map((line) => /\[.*\]/.exec(line)![0]).sort()).toEqual([
    '[Dead (tooltip)]',
    '[Help]',
    '[Sounds]',
  ]);
  // One bar over two things is one fault.
  expect(faults.filter((line) => line.includes('covers'))).toEqual([
    expect.stringContaining('(+1 like it)'),
  ]);
  // It is pressed at one width, then pictured and measured at both.
  expect(stdout).toContain('1000,1400 [Sounds]');
  expect(stdout).toContain('1, such as Delete (left alone)');
  expect(stdout).not.toContain('Deleted');
  expect(fs.readdirSync(path.dirname(file)).join()).toMatch(
    /traps-1000.png.*traps-1400.png/
  );
});
