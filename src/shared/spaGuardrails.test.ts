// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { addFirstPaintScripts, SETTLING_CLASS } from './boot/firstPaint';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SRC_ROOT = path.join(REPO_ROOT, 'src');

function listAppEntryHtml(): string[] {
  const entries: string[] = [];
  // Root landing page
  const rootEntry = path.join(SRC_ROOT, 'index.html');
  if (fs.existsSync(rootEntry)) entries.push(rootEntry);

  // Per-app entries
  for (const dirent of fs.readdirSync(SRC_ROOT, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue;
    if (dirent.name === 'shared') continue;
    const candidate = path.join(SRC_ROOT, dirent.name, 'index.html');
    if (fs.existsSync(candidate)) entries.push(candidate);
  }

  // Nested entries (e.g., src/drums/universal_tom/index.html)
  for (const dirent of fs.readdirSync(SRC_ROOT, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue;
    const appDir = path.join(SRC_ROOT, dirent.name);
    for (const inner of fs.readdirSync(appDir, { withFileTypes: true })) {
      if (!inner.isDirectory()) continue;
      const candidate = path.join(appDir, inner.name, 'index.html');
      if (fs.existsSync(candidate)) entries.push(candidate);
    }
  }

  return entries;
}

function listAppTsxRoots(): Array<{ app: string; file: string }> {
  const out: Array<{ app: string; file: string }> = [];
  for (const dirent of fs.readdirSync(SRC_ROOT, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue;
    if (dirent.name === 'shared') continue;
    const candidate = path.join(SRC_ROOT, dirent.name, 'App.tsx');
    if (fs.existsSync(candidate)) {
      out.push({ app: dirent.name, file: candidate });
    }
  }
  return out;
}

describe('SPA shell guardrails', () => {
  const entries = listAppEntryHtml();

  it('finds at least one app entry', () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  describe.each(entries.map((file) => [path.relative(REPO_ROOT, file), file]))(
    '%s',
    (_label, file) => {
      const html = fs.readFileSync(file, 'utf8');

      it('uses a lowercase <!doctype html> declaration', () => {
        expect(html).toMatch(/<!doctype html>/);
      });

      it('declares a color-scheme meta', () => {
        expect(html).toMatch(/<meta\s+name="color-scheme"/i);
      });

      it('has a critical inline <style> block on <html>', () => {
        expect(html).toMatch(/<style>[^<]*html\s*\{[^}]*background[^}]*\}[^<]*<\/style>/i);
      });

      it('is covered until its first screen has its fonts, unless it is plain HTML', () => {
        const isApp = /<script[^>]+src="[^"]*main\.tsx"/.test(html);
        expect(addFirstPaintScripts(html, 'v1').includes(`.${SETTLING_CLASS}::before`)).toBe(isApp);
      });

      it('links the shared stylesheet', () => {
        expect(html).toMatch(/href="\/styles\/shared\.css"/);
      });

      it('does not register a PWA manifest or service worker', () => {
        expect(html).not.toMatch(/<link[^>]+rel="manifest"/i);
        expect(html).not.toMatch(/navigator\.serviceWorker\.register/);
      });

      it('does not pull bundleable fonts from Google Fonts directly', () => {
        // Only Noto Color Emoji (not on @fontsource) is allowed as an exception.
        // Allow <link rel="preconnect"> warmups; block any stylesheet fetch
        // of a Google Fonts family other than Noto Color Emoji.
        const stylesheetFetches = Array.from(
          html.matchAll(/<link\b[^>]*href="([^"]*fonts\.googleapis\.com[^"]*)"[^>]*>/gi),
        ).map((match) => match[0]);
        const disallowed = stylesheetFetches.filter((tag) => {
          if (/rel=["']preconnect["']/i.test(tag)) return false;
          if (/Noto\+Color\+Emoji/.test(tag)) return false;
          return true;
        });
        expect(disallowed).toEqual([]);
      });

      it('asks for only the emoji it draws, not the whole 1.3 MB font', () => {
        // Scrapboard lets people pick any emoji.
        if (path.relative(REPO_ROOT, file) === 'src/scrapboard/index.html') return;
        const whole = [...html.matchAll(/fonts\.googleapis\.com[^"']*Noto\+Color\+Emoji[^"']*/gi)]
          .map(([url]) => url)
          .filter((url) => !/[?&]text=./.test(url));
        expect(whole).toEqual([]);
      });

      it('uses a single Cache-Control: no-cache meta (no no-store/must-revalidate/Pragma/Expires)', () => {
        expect(html).not.toMatch(/no-store/i);
        expect(html).not.toMatch(/must-revalidate/i);
        expect(html).not.toMatch(/http-equiv="Pragma"/i);
        expect(html).not.toMatch(/http-equiv="Expires"/i);
      });

      it('loads analytics only via consent script or localhost-guarded injection', () => {
        if (!/labs-cookie-consent\.js/.test(html) && !/analytics\.js/.test(html)) return;
        if (/labs-cookie-consent\.js/.test(html)) return;
        expect(html).toMatch(/localhost/);
        expect(html).toMatch(/127\.0\.0\.1/);
      });
    },
  );
});

describe('React app a11y guardrails', () => {
  const apps = listAppTsxRoots();

  it('finds at least one App.tsx', () => {
    expect(apps.length).toBeGreaterThan(0);
  });

  // Apps that do not render a conventional app shell with <main> (e.g. pure
  // 3D scenes or experiments) can opt out here. Keep this list tight.
  const MAIN_LANDMARK_OPT_OUT = new Set<string>([
    // Intentionally empty — if you need to add to this list, document why.
  ]);

  /** Dense single-task apps may omit <SkipToMain />; still require `<main id="main">`. */
  const SKIP_TO_MAIN_OPT_OUT = new Set<string>([]);

  describe.each(apps.map(({ app, file }) => [app, file]))('%s/App.tsx', (app, file) => {
    const source = fs.readFileSync(file, 'utf8');

    if (!MAIN_LANDMARK_OPT_OUT.has(app)) {
      it('renders a <main id="main"> landmark', () => {
        expect(source).toMatch(/<main[^>]*id=["']main["']/);
      });

      if (!SKIP_TO_MAIN_OPT_OUT.has(app)) {
        it('renders <SkipToMain /> from shared components', () => {
          expect(source).toMatch(/SkipToMain/);
        });
      }
    }

    it('does not import from the @mui/material barrel', () => {
      // Barrel imports look like: import { Button } from '@mui/material';
      // Path imports look like:   import Button from '@mui/material/Button';
      const barrelImport = /from\s+['"]@mui\/material['"]/;
      expect(source).not.toMatch(barrelImport);
    });
  });
});

describe('React StrictMode policy', () => {
  // Policy: new apps MUST wrap their root render in <React.StrictMode>. Older
  // apps listed below have not yet been migrated (they predate StrictMode
  // adoption and some rely on side-effecting renders that would double up).
  // Removing an app from this opt-out list requires a manual StrictMode audit
  // pass — do not add new apps here.
  const STRICT_MODE_OPT_OUT = new Set<string>();

  function listMainTsxRoots(): Array<{ app: string; file: string }> {
    const out: Array<{ app: string; file: string }> = [];
    for (const dirent of fs.readdirSync(SRC_ROOT, { withFileTypes: true })) {
      if (!dirent.isDirectory()) continue;
      if (dirent.name === 'shared') continue;
      const candidate = path.join(SRC_ROOT, dirent.name, 'main.tsx');
      if (fs.existsSync(candidate)) {
        out.push({ app: dirent.name, file: candidate });
      }
    }
    return out;
  }

  const mains = listMainTsxRoots();

  describe.each(mains.map(({ app, file }) => [app, file]))('%s/main.tsx', (app, file) => {
    const source = fs.readFileSync(file, 'utf8');
    const hasStrictMode = /<(React\.)?StrictMode\b/.test(source);

    it('wraps root render in LabsErrorBoundary', () => {
      expect(source).toMatch(/LabsErrorBoundary/);
      expect(source).toMatch(new RegExp(`appId=["']${app}["']`));
    });

    it('installs Labs crash handlers', () => {
      expect(source).toMatch(/installLabsCrashHandlers\(/);
    });

    // A comma after a closing tag is text, not punctuation: it prints at the end of the page,
    // which then scrolls a line further for nothing.
    it('prints no stray comma after the app', () => {
      expect(source).not.toMatch(/<\/[\w.]+>\s*[,;]\s*<\//);
    });

    if (STRICT_MODE_OPT_OUT.has(app)) {
      it('is on the StrictMode opt-out list (grandfathered)', () => {
        expect(hasStrictMode).toBe(false);
      });
    } else {
      it('wraps its root render in <React.StrictMode>', () => {
        expect(hasStrictMode).toBe(true);
      });
    }
  });
});

describe('Global scroll lock guardrails', () => {
  const cssFiles: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules') continue;
        walk(full);
        continue;
      }
      if (entry.name.endsWith('.css')) cssFiles.push(full);
    }
  };
  walk(SRC_ROOT);

  const offenders = cssFiles.filter((file) => {
    const css = fs.readFileSync(file, 'utf8');
    const locksHtmlBody =
      /(?:^|[,{}\s])html\s*,\s*body\s*\{[^}]*overflow\s*:\s*hidden/i.test(css) ||
      /(?:^|[,{}\s])html\s*\{[^}]*overflow\s*:\s*hidden/i.test(css) ||
      /(?:^|[,{}\s])body\s*\{[^}]*overflow\s*:\s*hidden/i.test(css);
    if (!locksHtmlBody) return false;
    return !css.includes('data-labs-scroll-lock-ok');
  });

  it('does not lock document scroll without data-labs-scroll-lock-ok opt-out', () => {
    expect(
      offenders.map((f) => path.relative(REPO_ROOT, f)),
      'Use data-labs-scroll-lock-ok on html/body when intentional scroll lock is required',
    ).toEqual([]);
  });
});

describe('Lighthouse baseline matches noindex meta tags', () => {
  const baselinePath = path.join(REPO_ROOT, 'docs', 'lighthouse-baseline.json');
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8')) as Record<
    string,
    { seo?: number }
  >;

  const noindexRoutes = listAppEntryHtml()
    .map((file) => {
      const html = fs.readFileSync(file, 'utf8');
      if (!/<meta\s+name="robots"\s+content="[^"]*\bnoindex\b/i.test(html)) return null;
      const rel = path.relative(SRC_ROOT, file).split(path.sep).join('/');
      const route = rel === 'index.html' ? '/' : `/${rel.replace(/\/index\.html$/, '/')}`;
      return { route, file: path.relative(REPO_ROOT, file) };
    })
    .filter((entry): entry is { route: string; file: string } => entry !== null);

  it('finds at least one noindex route in lighthouse-baseline.json', () => {
    expect(noindexRoutes.some(({ route }) => route in baseline)).toBe(true);
  });

  // Lighthouse's is-crawlable audit caps any page with `robots: noindex` around 63–69.
  // Leaving seo: 100 in lighthouse-baseline.json turns Nightly Portfolio Audit red (#471).
  it('caps committed seo baselines at <= 70 for routes marked noindex', () => {
    const mismatched = noindexRoutes
      .filter(({ route }) => (baseline[route]?.seo ?? 0) > 70)
      .map(({ route, file }) => `${route} (${file}): baseline seo=${baseline[route]?.seo}`);
    expect(mismatched).toEqual([]);
  });
});

