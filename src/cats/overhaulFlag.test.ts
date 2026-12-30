// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Cat Clicker ships two games: today's at `/cats/`, and the shelved overhaul at `/cats/overhaul/`.
 * The address is the flag. These tests follow every import from each page, so they fail if `/cats/`
 * ever opens the overhaul, or if either game starts loading the other's code or CSS.
 */
const LIVE = __dirname;
const OVERHAUL = path.join(LIVE, 'overhaul');
const inOverhaul = (file: string) => file.startsWith(OVERHAUL + path.sep);
const inCats = (file: string) => file.startsWith(LIVE + path.sep);

/** The file an import names, or null for a package. Throws rather than skip a path it cannot find. */
function resolveImport(from: string, name: string): string | null {
  if (!name.startsWith('.')) return null;
  const base = path.resolve(path.dirname(from), name.replace(/\?.*$/, ''));
  for (const end of ['', '.ts', '.tsx', '/index.ts', '/index.tsx'])
    if (path.extname(base + end) && existsSync(base + end)) return base + end;
  throw new Error(`${from} imports ${name}, which is not there`);
}

/** Every file in src/cats that the page can load, static and lazy imports alike. */
function filesLoadedBy(html: string): Set<string> {
  const entry = readFileSync(html, 'utf8').match(
    /<script type="module" src="(\.[^"]+)"/
  );
  if (!entry) throw new Error(`${html} loads no module`);
  const seen = new Set<string>();
  const queue = [path.resolve(path.dirname(html), entry[1])];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file) || !inCats(file)) continue;
    seen.add(file);
    // Imports that are commented out load nothing.
    const code = readFileSync(file, 'utf8').replace(
      /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm,
      ''
    );
    const names = code.matchAll(
      /(?:\bfrom|\bimport|\bimport\(|@import(?: url\()?)\s*['"]([^'"]+)['"]/g
    );
    for (const [, name] of names) {
      const next = resolveImport(file, name);
      if (next) queue.push(next);
    }
  }
  return seen;
}

const live = filesLoadedBy(path.join(LIVE, 'index.html'));
const overhaul = filesLoadedBy(path.join(OVERHAUL, 'index.html'));

describe('the Cat Clicker flag', () => {
  it('follows real imports, scripts and styles both', () => {
    for (const [files, root] of [
      [live, LIVE],
      [overhaul, OVERHAUL],
    ] as const) {
      expect(files).toContain(path.join(root, 'App.tsx'));
      expect(files).toContain(path.join(root, 'styles/cats.css'));
      expect(files.size).toBeGreaterThan(60);
    }
    // A lazy import counts too.
    expect(overhaul).toContain(path.join(OVERHAUL, 'artlab/ArtLab.tsx'));
  });

  it('opens the live game at /cats/, with none of the overhaul', () => {
    expect([...live].filter(inOverhaul)).toEqual([]);
  });

  it('opens the overhaul at /cats/overhaul/, with none of the live game', () => {
    expect([...overhaul].filter((file) => !inOverhaul(file))).toEqual([]);
  });

  it('never names the overhaul or its save in the live game', () => {
    const liveFiles = (
      readdirSync(LIVE, { recursive: true, withFileTypes: true }) as {
        name: string;
        parentPath: string;
        isFile(): boolean;
      }[]
    )
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name))
      .filter((file) => !inOverhaul(file) && /\.(tsx?|css|html)$/.test(file))
      .filter((file) => !/overhaul/i.test(path.basename(file)));
    expect(liveFiles.length).toBeGreaterThan(60);
    const guilty = liveFiles.filter((file) =>
      /overhaul|cats:save/i.test(readFileSync(file, 'utf8'))
    );
    expect(guilty).toEqual([]);
  });

  it('keeps the overhaul out of search results', () => {
    expect(readFileSync(path.join(OVERHAUL, 'index.html'), 'utf8')).toContain(
      '<meta name="robots" content="noindex" />'
    );
  });
});
