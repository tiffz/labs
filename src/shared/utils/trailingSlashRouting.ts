export function buildAppBasePathsFromEntryPaths(entryPaths: string[], srcRoot: string): Set<string> {
  const normalizedRoot = normalizePath(srcRoot);
  const routes = entryPaths
    .map((entryPath) => {
      const normalizedEntry = normalizePath(entryPath);
      if (!normalizedEntry.startsWith(normalizedRoot)) return null;
      const relativePath = normalizedEntry.slice(normalizedRoot.length).replace(/^\/+/, '');
      const dirPath = relativePath.replace(/\/index\.html$/, '').replace(/\/+$/, '');
      return dirPath ? `/${dirPath}` : '/';
    })
    .filter((route): route is string => Boolean(route))
    .filter((route) => route !== '/');
  return new Set(routes);
}

export function getCanonicalTrailingSlashRedirect(
  url: string | undefined,
  appBasePaths: Set<string>
): string | null {
  if (!url) return null;
  const [pathname, queryString = ''] = url.split('?');
  if (!pathname || pathname === '/' || pathname.endsWith('/')) return null;
  if (!appBasePaths.has(pathname)) return null;
  return `${pathname}/${queryString ? `?${queryString}` : ''}`;
}

/** Legacy Find the Beat URLs → Stanza (query preserved; hash handled by static redirect HTML). */
export function getLegacyBeatRedirect(url: string | undefined): string | null {
  if (!url) return null;
  const [pathname, queryString = ''] = url.split('?');
  if (pathname !== '/beat' && pathname !== '/beat/') return null;
  return `/stanza/${queryString ? `?${queryString}` : ''}`;
}

/** Legacy Palette Generator URLs → /palette/ (query preserved; hash handled by static redirect HTML). */
export function getLegacyPalettegenRedirect(url: string | undefined): string | null {
  if (!url) return null;
  const [pathname, queryString = ''] = url.split('?');
  if (pathname !== '/palettegen' && pathname !== '/palettegen/') return null;
  return `/palette/${queryString ? `?${queryString}` : ''}`;
}

/** Vocal Agility Trainer was folded into Melodia. Its links carried no query. */
export function getLegacyAgilityRedirect(url: string | undefined): string | null {
  const pathname = url?.split('?')[0];
  return pathname === '/agility' || pathname === '/agility/' ? '/melodia/' : null;
}

export function getLegacyAppRedirect(url: string | undefined): string | null {
  return getLegacyBeatRedirect(url) ?? getLegacyPalettegenRedirect(url) ?? getLegacyAgilityRedirect(url);
}

function normalizePath(input: string): string {
  return input.replace(/\\/g, '/');
}
