// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from './App';

/** The scene as a phone sees it for the first seconds: three.js is still on its way. */
vi.mock('./components/FormsThreeScene', () => ({
  default: () => {
    throw new Promise(() => {});
  },
}));

describe('Forms while the 3D scene loads', () => {
  it('already shows what to do and the controls that work without it', async () => {
    window.innerWidth = 390;
    render(<App />);
    expect(await screen.findByText('Loading 3D scene…')).toBeVisible();
    expect(screen.getByText(/Drag to rotate/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Generate new scene' })).toBeVisible();
    expect(screen.getByTitle('Hide intersections')).toBeVisible();
  });
});
