/**
 * Proof that each check `npm run look` adds (e2e/helpers/lookInPage.ts) can fail, and passes the same
 * thing done well. The checks it borrows have their own tests. The last two tests run the whole command.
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
    // Big letters have air above them that hides nothing.
    rule: 'covers',
    bad: '<p style="margin: 0">One word</p><h1 style="margin: 0; font-size: 160px; line-height: 0.3"><span>auld</span></h1>',
    good: '<p style="margin: 0">One word</p><h1 style="margin: 0; font-size: 160px; line-height: 0.7"><span>auld</span></h1>',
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
    // A line drawn through words is no box round them.
    rule: 'out-of-line',
    bad: '<div class="row"><b style="background: linear-gradient(#ddd, #ddd)">Ada</b><span style="position: relative; top: 3px">librarian</span></div>',
    good: '<div class="row" style="align-items: baseline"><b style="font-size: 26px; background: linear-gradient(red, red) 0 56% / 100% 2px no-repeat">Ada</b><span>librarian</span></div>',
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

test('look catches every fault, and passes the same thing done well', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const faults = async (html: string) => {
    await page.setContent(`<!DOCTYPE html>${STYLE}${html}`);
    await page.evaluate(installLook);
    return page.evaluate(() => window.__labsLook.faults());
  };
  for (const { rule, bad, good } of CASES) {
    const rules = (await faults(bad)).map((fault) => fault.rule);
    expect([...new Set(rules)], bad).toEqual([rule]);
    expect(await faults(good), good).toEqual([]);
  }
});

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

test('look sees what a press changed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  for (const { what, html, change } of PRESSES) {
    await page.setContent(`<!DOCTYPE html>${STYLE}${html}`);
    await page.evaluate(installLook);
    await page.evaluate(() => {
      window.__labsLook.aim(window.__labsLook.controls()[0].key);
      window.__labsLook.before();
    });
    await page.getByRole('button').first().click();
    const seen = await page.evaluate(() => window.__labsLook.after());
    expect(seen, what).toMatchObject(change);
  }
});

test('look knows what to press, and what may be on already', async ({
  page,
}) => {
  const controls = async (html: string) => {
    await page.setContent(`<!DOCTYPE html>${STYLE}${html}`);
    await page.evaluate(installLook);
    return page.evaluate(() => window.__labsLook.controls());
  };
  expect(
    await controls(
      `${PLAY}<div role="dialog" aria-modal="true" class="card"><button>Close</button></div>`
    ),
    'what lies behind a dialog'
  ).toMatchObject([
    { name: 'button "Play"', behind: true },
    { name: 'button "Close"', behind: false },
  ]);
  expect(
    await controls(
      '<div class="row"><button style="border: 0">Import</button><button>Verse</button><button>Chorus</button></div><button aria-pressed="true">Click</button>'
    ),
    'marked as on, or unlike its neighbours'
  ).toMatchObject([
    { name: 'button "Verse"', on: false },
    { name: 'button "Chorus"', on: false },
    { name: 'button "Import"', on: true },
    { name: 'button "Click"', on: true },
  ]);

  const [control, ...rest] = await controls(
    '<div class="row"><button style="background: gold">2/4</button><button>3/4</button><button>4/4</button></div>'
  );
  expect(control).toMatchObject({ name: 'button "3/4"', on: false });
  expect(new Set(rest.map(({ key }) => key)), 'one of a kind').toEqual(
    new Set([control.key])
  );
  const { x } = (await page.getByText('3/4').boundingBox())!;
  const spot = await page.evaluate(
    (key) => window.__labsLook.aim(key),
    control.key
  );
  expect(spot!.box[0], 'the one it names').toBe(Math.round(x));
});

test('look scrolls to a control that its list half hides', async ({ page }) => {
  await page.setContent(
    `<!DOCTYPE html>${STYLE}<div class="scroll">${PLAY}<div style="height: 50px"></div><button>Square wave</button></div><p>Credits</p>`
  );
  await page.evaluate(installLook);
  const spot = await page.evaluate(() =>
    window.__labsLook.aim(window.__labsLook.controls()[1].key)
  );
  expect(spot!.over).toBeNull();
  await page.mouse.click(spot!.x, spot!.y);
  await expect(page.getByText('Square wave')).toBeFocused();
});

/** Run the command as a person would. When they do it holds a lock, so it may never hang. */
const look = async (out: string, ...given: string[]) => {
  const args = ['scripts/look.mjs', ...given, '--out', out];
  const ran = promisify(execFile)(
    path.resolve('node_modules/.bin/tsx'),
    args,
    { timeout: 150_000 }
  );
  const { stdout, stderr, code } = await ran.then(
    (done) => ({ ...done, code: 0 }),
    (failed) => failed
  );
  const faults: string[] = stdout
    .split('\n')
    .filter((line: string) => /^ *\d+ .*\] [a-z-]+: /.test(line));
  return { stdout, stderr, code, faults };
};
const SILENCE =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

/**
 * What has made a dead button look alive: a tooltip, a rise under the pointer, a tune that plays on. And what looked
 * dead, shut or lost and is not. Two names on this page are ones that the command could take, and the title is the one
 * by which it knows our home page. Nothing here races the command: the tooltip comes when it has asked twice, the panel
 * at its third glance, and the tooltip of the button before is gone 80ms after it takes aim.
 */
const TRAPS = `<!DOCTYPE html><title>Tiff Zhang Labs</title>${STYLE}<style>button:hover { transform: translateY(-1px) }</style>
  <p><button onclick="localStorage.played = 1; tune(); setInterval(tune, 600)">Play</button></p>
  <p id="axe"><button aria-label="Dead" style="background: lime; border: 0; width: 60px" onmouseenter="asked = 0" onmouseleave="asked = NaN; tip.hidden = true"><svg width="20" height="20"></svg></button></p>
  <p id="once"><button onclick="glances = 0">Sounds</button></p>
  <p>${['Major', 'Minor', 'Blues'].map((key, i) => `<button onclick="for (const b of this.parentElement.children) b.style.background = b === this ? 'gold' : ''"${i ? '' : ' style="background: gold"'}>${key}</button>`).join('')}</p>
  <p><button role="tab" aria-selected="true">Songs</button></p>
  <p><button aria-pressed="true" onclick="this.ariaPressed = 'false'; console.error('Click is off')">Click</button></p>
  <p onmouseenter="guide.hidden = false" onmouseleave="guide.hidden = true" style="width: 60px"><button aria-expanded="false" onclick="guide.hidden = !guide.hidden">Help</button></p>
  <p><button onclick="new Audio('${SILENCE}').play().catch(() => {})">Song</button></p>
  <p><button onclick="field.focus()">Find</button> <input id="field" aria-label="Title"></p>
  <p><button onclick="below.style.background = 'gold'">Mark</button></p>
  <p><button aria-roledescription="draggable">Drag</button></p>
  <p><button onclick="console.error('Deleted')">Delete</button></p>
  <img src="https://example.com/cat.png" alt="">
  <div id="look"></div>
  <div id="guide" hidden class="card" style="position: absolute; left: 120px; top: 380px"><div style="width: 60px; overflow: hidden; white-space: nowrap">Dum, tak and ka</div></div>
  <div id="old" role="tooltip" hidden style="position: absolute; left: 90px; top: 20px">Make it bigger</div>
  <div id="tip" role="tooltip" hidden style="position: absolute; left: 90px; top: 60px; width: 60px; overflow: hidden; white-space: nowrap">It does nothing</div>
  <div id="late" hidden class="card" style="position: absolute; left: 120px; top: 150px"><button onclick="this.textContent = 'Grand'">Piano</button>
    <div style="width: 60px; overflow: hidden; white-space: nowrap">Sampled from a grand</div></div>
  <div style="width: 1600px; height: 400px"></div>
  <p id="below">Chorus</p>
  <div style="height: 100px"></div>
  <p class="row" style="font-size: 10px"><span>Credits</span><span>Licenses</span></p>
  <div class="bar" style="height: 60px"></div>
  <script>
    var look = 1;
    if (localStorage.played) once.remove();
    const audio = new AudioContext();
    const tune = () => [0, 0.2, 0.4].forEach((after) => { const note = audio.createOscillator(); note.connect(audio.destination); note.start(audio.currentTime + after); });
    let [asked, glances, until] = [NaN, NaN, 0];
    const { aim, tip: ask, after: glance } = __labsLook;
    __labsLook.aim = (key) => ((until = performance.now() + 80), aim(key));
    __labsLook.tip = () => (++asked === 2 && (tip.hidden = false), (old.hidden = performance.now() > until), ask());
    __labsLook.after = () => (++glances === 3 && (late.hidden = false), (look === 1 && axe.id === 'axe') || console.error('A name is gone'), glance());
    onkeydown = ({ key }) => key === 'Escape' && (late.hidden = true);
    onbeforeunload = (event) => event.preventDefault();
  </script>`;
const MOVES = `<!DOCTYPE html>${STYLE}${PLAY}<p id="lamp">On air</p><p style="font-size: 10px">Credits</p>
  <script>setInterval(() => (lamp.style.background = \`hsl(\${(Date.now() / 10) % 360} 90% 50%)\`), 50)</script>`;

test('the command names the dead button, no live one, and what it could not tell', async ({
  page,
}) => {
  test.setTimeout(180_000);
  // Longer than a file's name may be, and alike but for the number that the command adds.
  const out = test.info().outputPath();
  const files = [TRAPS, MOVES].map((html, i) => {
    const folder = path.join(out, `${i} a long name `.repeat(9));
    const file = path.join(folder, `${'and more '.repeat(20)}.html`);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(file, html);
    return pathToFileURL(file).href;
  });
  const ran = await look(out, ...files, '--widths', '1000', '--seconds', '90');
  expect(ran.stderr).toBe('');
  expect(ran.code).toBe(0);
  const of = (rule: string) =>
    ran.faults.filter((line) => line.includes(` ${rule}:`));

  expect(of('does-nothing')).toEqual([
    expect.stringContaining('button "Dead"'),
  ]);
  expect(ran.stdout).toContain('already on: Major; Songs; Click\n');
  expect(of('console-error'), 'pressed though on, no name gone').toEqual([
    expect.stringContaining('Click is off'),
  ]);
  expect(ran.stdout).toMatch(/Left alone on .*: Delete\n/);
  expect(ran.stdout).not.toContain('Not reached');
  expect(ran.stdout).toContain('the pages did without: example.com\n');
  expect(ran.stdout.match(/.+(?= moves by itself)/g)).toEqual([
    expect.stringMatching(/ \(2\)$/),
  ]);

  const cut = of('cut-off').map((line) => /\[.*\]/.exec(line)![0]);
  expect(cut.sort()).toEqual(['[Dead (tooltip)]', '[Help]', '[Sounds]']);
  expect(of('covers'), 'one bar over two things is one fault').toEqual([
    expect.stringContaining('(+1 like it)'),
  ]);
  expect(of('small-text'), 'each page has its own').toHaveLength(2);

  const sheets = fs.readdirSync(out).filter((name) => name.endsWith('00.png'));
  expect(sheets.map((name) => name.slice(-10)).sort()).toEqual([
    '2-1000.png',
    'e-1000.png',
  ]);
  const plain = sheets.sort()[0].replace(/png$/, 'plain.png');
  const size = fs.readFileSync(path.join(out, plain)).subarray(16, 24);
  expect([size.readUInt32BE(0), size.readUInt32BE(4)]).toEqual([1000, 900]);
  const png = fs.readFileSync(path.join(out, sheets[0]), 'base64');
  const beside = await page.evaluate(async (data) => {
    const file = await fetch(`data:image/png;base64,${data}`);
    const image = await createImageBitmap(await file.blob());
    const paper = new OffscreenCanvas(1000, 900).getContext('2d')!;
    paper.drawImage(image, -12, 0);
    const pixels = new Uint32Array(
      paper.getImageData(0, 0, 1000, 900).data.buffer
    );
    const lime = 0xff00ff00;
    return [pixels.indexOf(lime) - 1, pixels.lastIndexOf(lime) + 1].map((i) =>
      pixels[i].toString(16)
    );
  }, png);
  // The page is wider than the screen, and the mark still lies round the green button.
  expect(beside).toEqual(['ffff00ff', 'ffff00ff']);
});

test('the command opens a draft at the moment its address names', async () => {
  test.setTimeout(60_000);
  const out = test.info().outputPath();
  const file = path.join(out, 'idea', 'draft.html');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    `<!DOCTYPE html>${STYLE}<h1></h1><script>document.querySelector('h1').textContent = location.hash || 'Sing'</script>`
  );
  const ran = await look(
    out,
    ...[file, `${file}#wrong`, '--widths', '390', '--seconds', '4']
  );
  expect(ran.stderr).toBe('');
  const pictures = fs
    .readdirSync(out)
    .filter((name) => name.endsWith('.plain.png'))
    .sort();
  expect(pictures).toEqual([
    'idea_draft-390.plain.png',
    'idea_draft_wrong-390.plain.png',
  ]);
  const [sing, wrong] = pictures.map((name) =>
    fs.readFileSync(path.join(out, name), 'base64')
  );
  expect(sing).not.toBe(wrong);
});

test('the command says when a page is not there, and gives up on one that freezes', async ({
  baseURL,
}) => {
  test.setTimeout(180_000);
  const out = test.info().outputPath();
  const file = path.join(out, 'freezes.html');
  fs.writeFileSync(
    file,
    `<!DOCTYPE html>${STYLE}<button onclick="for (;;);">Loop</button>`
  );
  expect(
    await look(out, '/nowhere/', '--base', baseURL!, '--widths', '390')
  ).toEqual({
    stdout: '',
    stderr:
      'Could not look at /nowhere/ at 390: there is no such page or file\n',
    code: 1,
    faults: [],
  });
  const ran = await look(
    out,
    ...[pathToFileURL(file).href, '--widths', '390', '--seconds', '4']
  );
  expect(ran.stderr).toMatch(/^Gave up on .*freezes.html after 16 s\n$/);
  expect(ran.faults).toEqual([
    expect.stringContaining('no-answer: button "Loop"'),
  ]);
  expect(ran.code).toBe(1);
});
