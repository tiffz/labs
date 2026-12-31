// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterPaint } from './afterPaint';
import { createDistributionPdf } from '../zine/pdfExport';

const setHidden = (hidden: boolean) =>
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });

let frames: FrameRequestCallback[];
let settled: boolean;
const cancelFrame = vi.fn();
const waitForPaint = () => void afterPaint().then(() => (settled = true));

beforeEach(() => {
  vi.useFakeTimers();
  frames = [];
  settled = false;
  cancelFrame.mockClear();
  // Frames fire only when a test fires them, as in a tab that hides.
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', cancelFrame);
});
afterEach(() => {
  setHidden(false);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('afterPaint', () => {
  it('waits for the frame, then for the paint that follows it, and drops the fallback', async () => {
    waitForPaint();
    await vi.advanceTimersByTimeAsync(20);
    expect(settled).toBe(false);
    frames[0](20);
    await Promise.resolve();
    expect(settled, 'still inside the frame: nothing is painted yet').toBe(false);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up on the frame after 100 ms when the tab hides mid-wait', async () => {
    waitForPaint();
    await vi.advanceTimersByTimeAsync(99);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    expect(cancelFrame).toHaveBeenCalledWith(1);
  });

  it('asks for no frame in a hidden tab, but still lets other work run', async () => {
    setHidden(true);
    waitForPaint();
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(vi.getTimerCount(), 'Chrome slows hidden timers to one a minute').toBe(0);
    vi.useRealTimers();
    await vi.waitFor(() => expect(settled).toBe(true));
    expect(frames).toHaveLength(0);
  });
});

describe('a PDF export in a hidden tab', () => {
  it('finishes', async () => {
    vi.useRealTimers();
    vi.stubGlobal('requestAnimationFrame', () => 1);
    setHidden(true);
    const pixel =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const pdf = await createDistributionPdf([
      { label: '1', dataUrl: pixel },
      { label: '2', dataUrl: pixel },
    ]);
    expect(pdf.size).toBeGreaterThan(0);
  });
});
