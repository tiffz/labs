// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { useLayoutEffect, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import World2D from './World2D';

/** How far the camera has moved across the room, in pixels. */
const cameraX = () =>
  Number(
    /translate3d\(-?([\d.]+)px/.exec(
      document.querySelector<HTMLElement>('.world-content')?.style.transform ??
        ''
    )?.[1]
  );

describe('World2D', () => {
  it('points the camera at the cat before the first paint, so the room never slides into place', () => {
    // A parent's layout effect runs after its children's and before the browser paints: what it
    // reads here is the first frame.
    let firstFrame: number | undefined;
    function FirstFrame({ children }: { children: ReactNode }) {
      useLayoutEffect(() => {
        firstFrame ??= cameraX();
      });
      return children;
    }

    render(
      <FirstFrame>
        <World2D catWorldPosition={{ x: 1300 }}>
          <span />
        </World2D>
      </FirstFrame>
    );

    expect(cameraX()).toBeGreaterThan(0);
    expect(firstFrame).toBe(cameraX());
  });
});
