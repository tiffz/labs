import type { Plugin, Rollup } from 'vite';

const ICON_FONT = /material-symbols-labs-[\w-]+\.woff2$/;

/** Every chunk the page loads at startup. */
function startupChunks(
  entry: Rollup.OutputChunk,
  bundle: Rollup.OutputBundle
): Rollup.OutputChunk[] {
  const found = new Set([entry]);
  for (const chunk of found) {
    for (const fileName of chunk.imports) {
      const next = bundle[fileName];
      if (next?.type === 'chunk') found.add(next);
    }
  }
  return [...found];
}

/** The icon font's file name when the page's startup CSS declares it, else undefined. */
export function findIconFont(
  entry: Rollup.OutputChunk,
  bundle: Rollup.OutputBundle
): string | undefined {
  const font = Object.keys(bundle).find((fileName) => ICON_FONT.test(fileName));
  if (!font) return undefined;
  const baseName = font.slice(font.lastIndexOf('/') + 1);
  const declared = startupChunks(entry, bundle).some((chunk) =>
    [...(chunk.viteMetadata?.importedCss ?? [])].some((cssFile) => {
      const css = bundle[cssFile];
      return css?.type === 'asset' && String(css.source).includes(baseName);
    })
  );
  return declared ? font : undefined;
}

/**
 * Starts the icon font download with the page. Without this the browser finds the font only after it
 * has fetched the stylesheet, run the app and drawn an icon. Low priority, because the page paints
 * nothing until its scripts arrive and the font must not compete with them.
 */
export function preloadIconFontPlugin(): Plugin {
  return {
    name: 'labs-preload-icon-font',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle, chunk }) {
        const font = bundle && chunk ? findIconFont(chunk, bundle) : undefined;
        if (!font) return [];
        return [
          {
            tag: 'link',
            attrs: {
              rel: 'preload',
              as: 'font',
              type: 'font/woff2',
              href: `/${font}`,
              crossorigin: '',
              fetchpriority: 'low',
            },
            injectTo: 'head',
          },
        ];
      },
    },
  };
}
