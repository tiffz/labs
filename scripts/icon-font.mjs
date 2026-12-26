#!/usr/bin/env node
/* global document, Image -- the font comparisons run in the page via page.evaluate */
/**
 * The icon font every app loads, cut down to the icons the apps draw.
 *
 * The published Material Symbols font holds about 4,000 icons and weighs 3.9 MB. Every app downloaded
 * all of it, and icons stay hidden until it arrives, so a first visit on slow phone data showed blank
 * buttons for over 20 seconds (measured on production, 2026-12-26). The cut font is about 80 KB.
 *
 *   npm run check:icon-font      Fails when the code names an icon the font does not hold.
 *   npm run generate:icon-font   Rebuilds the font. Needs a network connection and Chromium.
 *
 * Rebuilding asks the Google Fonts API for only the named icons, then draws each one in Chromium with
 * the new font and with the full font from the `material-symbols` dev dependency, and refuses to write
 * a font that draws any of them differently. Builds, tests and visitors never call that API.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FONT_PATH = join(ROOT, 'src/shared/ui/icons/material-symbols-labs.woff2');
const NAMES_PATH = join(ROOT, 'src/shared/ui/icons/materialSymbolsLabs.json');
const FULL_FONT_DIR = dirname(
  fileURLToPath(import.meta.resolve('material-symbols/index.css'))
);

/** Ranges the CSS uses: optical size 20-48, weight 200 (drums hint) to 700 (inherited bold), fill. */
const AXES = 'opsz,wght,FILL,GRAD@20..48,200..700,0..1,0';

const ICON_CLASS = /material-(symbols|icons)/;
const ICON_WORD = /icon|glyph/i;
const ICON_NAME = /^[a-z][a-z0-9_]{1,40}$/;

function isIconElement(opening) {
  return (
    ICON_CLASS.test(opening.attributes.getText()) ||
    /Icon|Symbol/.test(opening.tagName.getText())
  );
}

/** True when `node` sits in something about icons: `<XIcon name>`, `icon: …`, `iconName = …`, `icon('…')`. */
function isInIconContext(node) {
  for (
    let parent = node.parent, depth = 0;
    parent && depth < 7;
    parent = parent.parent, depth += 1
  ) {
    if (ts.isJsxElement(parent)) return isIconElement(parent.openingElement);
    if (ts.isJsxAttribute(parent)) {
      return (
        ICON_WORD.test(parent.name.getText()) ||
        /Icon|Symbol/.test(parent.parent.parent.tagName.getText())
      );
    }
    if (ts.isCallExpression(parent))
      return ICON_WORD.test(parent.expression.getText());
    const named =
      ts.isPropertyAssignment(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isVariableDeclaration(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isTypeAliasDeclaration(parent) ||
      ts.isParameter(parent);
    if (named && parent.name && ICON_WORD.test(parent.name.getText()))
      return true;
  }
  return false;
}

/**
 * Icon names in one source file. `drawn` are written inside an icon element, so they are icons for
 * certain. `possible` are strings that read like an icon name (`skip_next`, or `star` under `icon:`).
 */
export function findIconNames(source, fileName = 'file.tsx') {
  const drawn = new Set();
  const possible = new Set();
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) {
      const text = node.text.trim();
      if (ICON_NAME.test(text)) {
        const inElement =
          ts.isJsxText(node) &&
          ts.isJsxElement(node.parent) &&
          ICON_CLASS.test(node.parent.openingElement.attributes.getText());
        if (inElement) drawn.add(text);
        else if (text.includes('_') || isInIconContext(node))
          possible.add(text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { drawn, possible };
}

function listSourceFiles(dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) listSourceFiles(full, found);
    else if (
      /\.tsx?$/.test(entry.name) &&
      !/\.(test|spec|d)\.tsx?$/.test(entry.name) &&
      entry.name !== 'generatedSharedCatalog.ts'
    ) {
      found.push(full);
    }
  }
  return found;
}

function scanSources() {
  const drawn = new Map();
  const possible = new Map();
  for (const path of listSourceFiles(join(ROOT, 'src'))) {
    const names = findIconNames(readFileSync(path, 'utf8'), path);
    const where = relative(ROOT, path);
    for (const name of names.drawn)
      if (!drawn.has(name)) drawn.set(name, where);
    for (const name of names.possible)
      if (!possible.has(name)) possible.set(name, where);
  }
  return { drawn, possible };
}

/** Names the full font publishes. Older names (`expand_more`) still draw but are missing here. */
function readPublishedNames() {
  const types = readFileSync(join(FULL_FONT_DIR, 'index.d.ts'), 'utf8');
  return new Set(
    [...types.matchAll(/"([a-z0-9_]+)"/g)].map((match) => match[1])
  );
}

/** Names the code uses that the font lacks, each with a file that uses it. */
export function findMissingIcons(
  { drawn, possible },
  heldNames,
  publishedNames
) {
  const missing = [...drawn].filter(([name]) => !heldNames.has(name));
  for (const [name, where] of possible) {
    if (!heldNames.has(name) && publishedNames.has(name) && !drawn.has(name))
      missing.push([name, where]);
  }
  return missing.sort(([a], [b]) => a.localeCompare(b));
}

function check() {
  const held = new Set(JSON.parse(readFileSync(NAMES_PATH, 'utf8')).names);
  if (!existsSync(FONT_PATH))
    throw new Error(`${relative(ROOT, FONT_PATH)} is missing`);
  const missing = findMissingIcons(scanSources(), held, readPublishedNames());
  if (missing.length === 0) {
    console.log(`check:icon-font: ok (${held.size} icons)`);
    return;
  }
  console.error(
    'check:icon-font: the icon font does not hold these icons, so they would not draw:\n'
  );
  for (const [name, where] of missing) console.error(`  ${name}  (${where})`);
  console.error(
    '\nRun `npm run generate:icon-font` and commit the font and the name list with your change.'
  );
  process.exitCode = 1;
}

/** Weight, size and fill of each comparison. Size matters: the font draws small icons with heavier lines. */
const STYLES = [
  [400, 20, 0],
  [400, 24, 0],
  [400, 48, 0],
  [200, 24, 0],
  [700, 24, 0],
  [400, 24, 1],
];
const CELL = 64;

async function withFontPage(fonts, run) {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: CELL * 16, height: 800 },
    });
    const faces = Object.entries(fonts).map(
      ([family, bytes]) =>
        `@font-face{font-family:${family};font-weight:100 700;src:url(data:font/woff2;base64,${bytes.toString('base64')})}`
    );
    await page.setContent(
      `<style>${faces.join('')}body{margin:0}#grid{display:grid;grid-template-columns:repeat(16,${CELL}px)}` +
        `#grid span{height:${CELL}px;overflow:hidden;white-space:nowrap;line-height:1}</style><div id="grid"></div>`
    );
    await page.evaluate(
      (names) =>
        Promise.all(names.map((name) => document.fonts.load(`24px ${name}`))),
      Object.keys(fonts)
    );
    return await run(page);
  } finally {
    await browser.close();
  }
}

/** The candidates the full font draws as one icon. This catches older names its type list leaves out. */
function findDrawable(candidates, fullFont) {
  return withFontPage({ Full: fullFont }, (page) =>
    page.evaluate((names) => {
      const context = document.createElement('canvas').getContext('2d');
      context.font = '400 48px Full';
      return names.filter(
        (name) => Math.abs(context.measureText(name).width - 48) < 1
      );
    }, candidates)
  );
}

/** Names that the two fonts draw differently in any of `STYLES`. */
function findDifferences(names, fullFont, cutFont) {
  return withFontPage({ Full: fullFont, Cut: cutFont }, async (page) => {
    const different = new Set();
    for (const [weight, size, fill] of STYLES) {
      const shots = [];
      for (const family of ['Full', 'Cut']) {
        await page.evaluate(
          ({ iconNames, style }) => {
            const grid = document.getElementById('grid');
            grid.replaceChildren(
              ...iconNames.map((name) => {
                const cell = document.createElement('span');
                cell.style.cssText = style;
                cell.textContent = name;
                return cell;
              })
            );
          },
          {
            iconNames: names,
            style: `font:${weight} ${size}px ${family};font-variation-settings:'FILL' ${fill}`,
          }
        );
        shots.push(
          (await page.locator('#grid').screenshot()).toString('base64')
        );
      }
      const cells = await page.evaluate(
        async ({ images, cell }) => {
          const [full, cut] = await Promise.all(
            images.map(async (data) => {
              const image = new Image();
              image.src = `data:image/png;base64,${data}`;
              await image.decode();
              const canvas = document.createElement('canvas');
              canvas.width = image.width;
              canvas.height = image.height;
              const context = canvas.getContext('2d');
              context.drawImage(image, 0, 0);
              return context.getImageData(0, 0, canvas.width, canvas.height);
            })
          );
          const changed = new Map();
          for (let i = 0; i < full.data.length; i += 4) {
            if (Math.abs(full.data[i] - cut.data[i]) <= 32) continue;
            const pixel = i / 4;
            const index =
              Math.floor(Math.floor(pixel / full.width) / cell) * 16 +
              Math.floor((pixel % full.width) / cell);
            changed.set(index, (changed.get(index) ?? 0) + 1);
          }
          return [...changed]
            .filter(([, count]) => count > 4)
            .map(([index]) => index);
        },
        { images: shots, cell: CELL }
      );
      for (const index of cells)
        different.add(
          `${names[index]} (weight ${weight}, ${size}px, fill ${fill})`
        );
    }
    return [...different];
  });
}

async function fetchCutFont(names) {
  // The API picks what to send from the browser it thinks it is talking to. A shorter string than this
  // gets one fixed-weight file per weight, with no fill.
  const headers = {
    'user-agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  };
  const url = `https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:${AXES}&icon_names=${names.join(',')}`;
  const css = await fetch(url, { headers });
  if (!css.ok)
    throw new Error(`Google Fonts answered ${css.status} for the icon list`);
  const source = (await css.text()).match(
    /url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\) format\('woff2'\)/
  );
  if (!source)
    throw new Error('Google Fonts sent no woff2 file for the icon list');
  const font = await fetch(source[1]);
  if (!font.ok)
    throw new Error(`Google Fonts answered ${font.status} for the font file`);
  return Buffer.from(await font.arrayBuffer());
}

async function generate() {
  const fullFont = readFileSync(
    join(FULL_FONT_DIR, 'material-symbols-outlined.woff2')
  );
  const { drawn, possible } = scanSources();
  const drawable = await findDrawable(
    [...new Set([...drawn.keys(), ...possible.keys()])],
    fullFont
  );
  const unknown = [...drawn].filter(([name]) => !drawable.includes(name));
  if (unknown.length > 0) {
    throw new Error(
      `Not Material Symbols icons: ${unknown.map(([name, where]) => `${name} (${where})`).join(', ')}`
    );
  }
  const names = drawable.sort();
  const cutFont = await fetchCutFont(names);
  const different = await findDifferences(names, fullFont, cutFont);
  if (different.length > 0)
    throw new Error(
      `These icons draw differently in the cut font: ${different.join(', ')}`
    );
  writeFileSync(FONT_PATH, cutFont);
  writeFileSync(
    NAMES_PATH,
    `${JSON.stringify({ axes: AXES, names }, null, 2)}\n`
  );
  console.log(
    `generate:icon-font: ${names.length} icons, ${Math.round(cutFont.byteLength / 1024)} KB`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await (process.argv.includes('--write') ? generate() : check());
}
