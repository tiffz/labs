import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Tests that hold every app to the same rules. They may read each app, and no app may read them. */
const TESTS_OF_EVERY_APP = 'mergeLaws';

function collectTsFiles(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTsFiles(fullPath, out);
      continue;
    }
    if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      out.push(fullPath);
    }
  }
}

function extractImportSpecifiers(source) {
  return [...source.matchAll(/\b(?:from|import)[\s(]*['"]([^'"]+)['"]/g)].map((match) => match[1]);
}

function run() {
  const thisFileDir = path.dirname(fileURLToPath(import.meta.url));
  const srcRoot = path.resolve(thisFileDir, '..', 'src');
  // Every folder but `shared`, so `labsHome` and a folder without a page count too.
  const folders = fs.readdirSync(srcRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  const APP_DIRS = new Set(folders.map((entry) => entry.name).filter((name) => name !== 'shared'));
  const files = [];
  collectTsFiles(srcRoot, files);

  const violations = [];

  for (const file of files) {
    const relFromSrc = path.relative(srcRoot, file).replaceAll(path.sep, '/');
    const sourceApp = relFromSrc.split('/')[0] ?? '';
    if (!APP_DIRS.has(sourceApp) && sourceApp !== 'shared') continue;
    if (sourceApp === TESTS_OF_EVERY_APP) continue;

    const text = fs.readFileSync(file, 'utf8');
    const specs = extractImportSpecifiers(text);

    for (const spec of specs) {
      if (!spec.startsWith('.')) continue;

      const resolved = path.resolve(path.dirname(file), spec);
      const relTarget = path.relative(srcRoot, resolved).replaceAll(path.sep, '/');
      if (relTarget.startsWith('..')) continue;

      const targetApp = relTarget.split('/')[0] ?? '';

      if (sourceApp === 'shared') {
        if (!APP_DIRS.has(targetApp)) continue;
        violations.push(`${relFromSrc} -> ${spec} (shared must not import ${targetApp})`);
        continue;
      }

      if (!APP_DIRS.has(targetApp) || targetApp === sourceApp) continue;
      violations.push(`${relFromSrc} -> ${spec} (targets ${targetApp} from ${sourceApp})`);
    }
  }

  if (violations.length > 0) {
    console.error('Cross-app imports are forbidden. Move reusable code/assets into src/shared/**.');
    console.error(violations.join('\n'));
    process.exit(1);
  }
}

run();
