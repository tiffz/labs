import '@fontsource/noto-music';

/** Keeps the palette's note symbols hidden until their font arrives, so no fallback symbol flashes. */
export function showNoteSymbolsWhenLoaded(): void {
  const show = () =>
    document.documentElement.classList.add('note-symbols-ready');
  if (!document.fonts) {
    show();
    return;
  }
  // Name a real symbol: without one the browser loads only the font's Latin file.
  document.fonts.load('16px "Noto Music"', '𝄽').then(show, show);
}
