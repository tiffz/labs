import './materialSymbolsLabs.css';
import './materialIcons.css';

const ICON_FONT = '400 24px "Material Symbols Outlined"';

let initialized = false;

async function loadIconFont(): Promise<void> {
  // `load` finds no font until the stylesheet that declares it has applied.
  while ((await document.fonts.load(ICON_FONT)).length === 0) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/**
 * Hides icons until their font arrives, so nobody sees an icon's name as text. `<html>` carries
 * `icons-pending` until then and `icons-ready` after. If the font fails to load, icons stay hidden
 * and their buttons keep their labels.
 *
 * Whether the font holds a given icon is settled before release, by `npm run check:icon-font`. This
 * used to be checked here, by measuring every icon on the page: one missing icon hid them all.
 *
 * No page preloads the font. On a slow phone that brought icons 0.2 to 1.3 s sooner but delayed first
 * paint by 0.4 s in six of seven apps (live site, 2026-12-26, 5 loads each way).
 */
export function initMaterialIconRuntime(): void {
  if (initialized) return;
  initialized = true;

  const root = document.documentElement;
  const markReady = () => {
    root.classList.remove('icons-pending');
    root.classList.add('icons-ready');
  };

  if (!document.fonts) {
    markReady();
    return;
  }
  root.classList.add('icons-pending');
  loadIconFont().then(markReady, () => {});
}
