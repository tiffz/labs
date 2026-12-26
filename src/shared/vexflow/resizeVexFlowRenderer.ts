import type { Renderer, SVGContext } from 'vexflow/core';

/**
 * Size a VexFlow SVG drawing without pinning the element that holds it.
 *
 * `SVGContext.resize` also writes `width` onto the container element and onto
 * the `<svg>`'s inline style. Up to VexFlow 5.0 it wrote them without a unit
 * (`"634"`), which the browser drops, so only the `width`/`height` attributes
 * took effect. VexFlow 5.11 writes `"634px"`, which sticks: a container styled
 * `width: 100%` gets pinned to the drawing's width, and a surface that lays out
 * from `container.clientWidth` reads its own last drawing back and shrinks on
 * every redraw. Words lost 50px of score width and wrapped a measure that fit.
 *
 * This restores the inline sizes the call overwrote, which is what every
 * surface was written against. Callers that want a sized container set it
 * themselves, after this call.
 */
export function resizeVexFlowRenderer(
  renderer: Renderer,
  container: HTMLElement,
  width: number,
  height: number
): void {
  const context = renderer.getContext();
  const svg = 'svg' in context ? (context as SVGContext).svg : null;
  const before = {
    container: container.style.width,
    svgWidth: svg?.style.width ?? '',
    svgHeight: svg?.style.height ?? '',
  };
  renderer.resize(width, height);
  container.style.width = before.container;
  if (svg) {
    svg.style.width = before.svgWidth;
    svg.style.height = before.svgHeight;
  }
}
