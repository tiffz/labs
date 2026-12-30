#!/usr/bin/env node
/**
 * Makes an empty app: live at its address, listed nowhere, kept out of search.
 *
 *   npm run new:app -- tuner "Guitar Tuner"
 *
 * It works out every file before it writes the first, so a refusal changes nothing. The import check,
 * knip and the app's own browser test run find the app by its folder.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const [id = '', name = '', ...extra] = process.argv.slice(2);
const at = (file) => path.join(root, file);
const read = (file) => fs.readFileSync(at(file), 'utf8');
const fail = (message) => {
  console.error(`new:app: ${message}\nUse: npm run new:app -- tuner "Guitar Tuner"`);
  process.exit(1);
};

/** What the empty app weighs today, in KB. When an app outgrows its line, the size checks say how to record it again. */
const STARTER_KB = {
  'docs/bundle-size-baseline.json': 228,
  'docs/page-load-baseline.json': 383,
};
const THEME = 'src/shared/ui/theme/appTheme.ts';
const BUILD = 'vite.config.ts';
const ROUTES = 'e2e/routeRegistry.ts';
const TIERS = 'docs/app-quality-tiers.json';

if (extra.length > 0) fail('put the name in quotes.');
if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(id)) fail('the id is the folder and the address: lowercase letters, digits and hyphens.');
if (!/^[\p{L}\p{N}][\p{L}\p{N} '-]*$/u.test(name)) fail('give a name of letters, digits, spaces, hyphens and apostrophes.');
const key = id.includes('-') ? `'${id}'` : id;
if (fs.existsSync(at(`src/${id}`)) || fs.existsSync(at(`public/${id}`)) || read(THEME).includes(`| '${id}'`))
  fail(`"${id}" is taken: src/${id}, public/${id} (old addresses live there) or a theme has that name.`);
if (read(BUILD).includes(`\n  ${key}: resolve(`)) fail(`"${id}" already names a page in ${BUILD}.`);

const fromTemplate = (template) =>
  read(`src/shared/templates/${template}`)
    .replaceAll('TODO: App Name', name)
    .replaceAll('TODO: describe this app.', `${name}, in development.`)
    .replaceAll('TODO_APP', id);

function insertBefore(file, anchor, text) {
  const [before, after, ...more] = read(file).split(anchor);
  if (after === undefined || more.length > 0) fail(`cannot find one "${anchor.trim()}" in ${file}. Fix the anchor in scripts/new-app.mjs.`);
  return `${before}${text}${anchor}${after}`;
}

function withKey(file, edit) {
  const data = JSON.parse(read(file));
  return `${JSON.stringify(edit(data) ?? data, null, 2)}\n`;
}

const created = {
  [`src/${id}/index.html`]: fromTemplate('app-index.starter.html'),
  [`src/${id}/main.tsx`]: fromTemplate('app-main.starter.tsx'),
  [`src/${id}/App.tsx`]: fromTemplate('app-app.starter.tsx'),
  [`src/${id}/${id}.css`]: fromTemplate('app-layout.starter.css'),
  [`src/${id}/README.md`]: `# ${name}

**Stage:** in development, listed nowhere · **Route:** \`/${id}/\` · **Tier:** experimental

An empty app. Say here what it is for.
`,
  [`src/${id}/CUJs.md`]: `# Critical user journeys: ${name}

Index: [\`docs/CRITICAL_USER_JOURNEYS.md\`](../../docs/CRITICAL_USER_JOURNEYS.md).

None yet. Write the main one when the app does something.
`,
  [`src/${id}/DESIGN.md`]: `# ${name}: design

Colours: the starter's, in \`${THEME}\` and \`${id}.css\`. Record each design decision here with its date.
`,
  [`public/icons/favicon-${id}.svg`]: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="8" fill="#4f46e5" />
  <text x="16" y="23" font-family="system-ui, sans-serif" font-size="20" font-weight="700" text-anchor="middle" fill="#fff">${name[0].toUpperCase()}</text>
</svg>
`,
};

for (const file of Object.keys(created)) if (fs.existsSync(at(file))) fail(`${file} exists already.`);

const theme = insertBefore(THEME, `;\n\ninterface AppThemeConfig`, `\n  | '${id}'`);
const themeRow = `  ${key}: buildTheme({ mode: 'light', ...MUSIC_LIGHT_DEFAULT, primary: '#4f46e5' }),\n`;
const edited = {
  // Last, because the order of the inputs decides the order of the stylesheets in every app.
  [BUILD]: insertBefore(BUILD, '} as const;\n\nconst SRC_ROOT', `  ${key}: resolve(__dirname, 'src/${id}/index.html'),\n`),
  [THEME]: theme.replace(/(const THEMES: .* = \{\n)/, `$1${themeRow}`),
  [ROUTES]: insertBefore(
    ROUTES,
    '];\n\nexport const SMOKE_ROUTE_SPECS',
    `  {
    route: '/${id}/',
    title: /${name}/i,
    visibleSelector: '#main',
    smoke: true,
    // No comparison pictures until the look is settled.
    visual: false,
  },
`
  ),
  [TIERS]: withKey(TIERS, (data) => {
    data.apps[id] = { tier: 'experimental', criticality: 'low', usage: null, why: `${name}: new and unlisted.` };
  }),
};
for (const [file, kb] of Object.entries(STARTER_KB)) {
  edited[file] = withKey(file, (sizes) =>
    Object.fromEntries(Object.entries({ ...sizes, [`/${id}/`]: kb }).sort(([a], [b]) => a.localeCompare(b)))
  );
}

/** One step back for each step taken, so a failed write leaves the checkout as it was. */
const undo = [];
try {
  fs.mkdirSync(at(`src/${id}`));
  undo.unshift(() => fs.rmdirSync(at(`src/${id}`)));
  for (const [file, text] of Object.entries(created)) {
    fs.closeSync(fs.openSync(at(file), 'wx'));
    undo.unshift(() => fs.rmSync(at(file)));
    fs.writeFileSync(at(file), text);
  }
  for (const [file, text] of Object.entries(edited)) {
    const old = read(file);
    undo.unshift(() => fs.writeFileSync(at(file), old));
    fs.writeFileSync(at(file), text);
  }
} catch (error) {
  for (const step of undo) step();
  fail(`${error.message}. Removed the files this run made and put back the ones it edited.`);
}

console.log(`Created:\n${Object.keys(created).map((file) => `  ${file}`).join('\n')}
Edited:\n${Object.keys(edited).map((file) => `  ${file}`).join('\n')}

Yours to do: write the description in index.html and README.md, choose the colours (index.html,
appTheme.ts, ${id}.css) and draw the icon. Then \`npm run presubmit\`. What it needs before it is listed or
saves data: .agents/skills/labs-new-micro-app/SKILL.md.`);
