// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Renderer } from 'vexflow/core';
import { describe, expect, it } from 'vitest';

import { resizeVexFlowRenderer } from './resizeVexFlowRenderer';

function rendererIn(container: HTMLElement): Renderer {
  return new Renderer(container as HTMLDivElement, Renderer.Backends.SVG);
}

describe('resizeVexFlowRenderer', () => {
  it('sizes the drawing but leaves the container free to fill its column', () => {
    const container = document.createElement('div');
    const renderer = rendererIn(container);

    resizeVexFlowRenderer(renderer, container, 634, 512);

    expect(container.style.width).toBe('');
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('width')).toBe('634');
    expect(svg?.getAttribute('height')).toBe('512');
    expect(svg?.style.width).toBe('');
    expect(svg?.style.height).toBe('');
  });

  it('keeps a width the caller set on the container itself', () => {
    const container = document.createElement('div');
    container.style.width = '50%';
    const renderer = rendererIn(container);

    resizeVexFlowRenderer(renderer, container, 634, 512);

    expect(container.style.width).toBe('50%');
  });

  it('is needed: VexFlow resize pins the container on its own', () => {
    // If this starts failing, VexFlow stopped writing the container width and the
    // helper can go. Until then, a direct `renderer.resize` shrinks Words' score.
    const container = document.createElement('div');
    rendererIn(container).resize(634, 512);
    expect(container.style.width).toBe('634px');
  });
});

/**
 * Every module that draws with VexFlow must size through the helper. Derived, not
 * listed: any source file that constructs a `Renderer` is enrolled by existing.
 */
describe('no notation surface calls renderer.resize directly', () => {
  const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const helper = path.join(srcRoot, 'shared', 'vexflow', 'resizeVexFlowRenderer.ts');

  function sourceFiles(dir: string, out: string[] = []): string[] {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') sourceFiles(full, out);
      } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
        out.push(full);
      }
    }
    return out;
  }

  const surfaces = sourceFiles(srcRoot).filter(
    (file) =>
      file !== helper &&
      /from ['"]vexflow\/core['"]/.test(fs.readFileSync(file, 'utf8')) &&
      /^[^*/]*new Renderer\s*\(/m.test(fs.readFileSync(file, 'utf8'))
  );

  it('finds the surfaces', () => {
    expect(surfaces.length).toBeGreaterThanOrEqual(10);
  });

  it.each(surfaces.map((file) => [path.relative(srcRoot, file), file]))(
    '%s sizes through resizeVexFlowRenderer',
    (_name, file) => {
      const src = fs.readFileSync(file, 'utf8');
      expect(src).not.toMatch(/\.resize\s*\(/);
    }
  );
});
