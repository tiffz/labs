import { describe, expect, it } from 'vitest';
import { fitStaffLines } from './fitStaffLines';

const none = () => false;

describe('fitStaffLines', () => {
  it('ends every line at the same edge, whether it was short or a little long', () => {
    const fitted = fitStaffLines([220, 200, 340], [[0], [1], [2]], 320, none);
    expect(fitted).toEqual([320, 320, 320]);
  });

  it('shares the room between the measures of a line, in proportion', () => {
    expect(fitStaffLines([100, 50], [[0, 1]], 300, none)).toEqual([200, 100]);
  });

  it('keeps a repeat sign at its own width', () => {
    expect(fitStaffLines([200, 60], [[0, 1]], 320, (i) => i === 1)).toEqual([260, 60]);
  });

  it('leaves a line alone when it is far too long, or holds only repeat signs', () => {
    expect(fitStaffLines([520, 60], [[0], [1]], 320, (i) => i === 1)).toEqual([520, 60]);
  });

  it('leaves a measure that no line draws alone', () => {
    expect(fitStaffLines([200, 210], [[0]], 320, none)).toEqual([320, 210]);
  });
});
