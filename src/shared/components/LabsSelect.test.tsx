// @vitest-environment jsdom
import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import LabsSelect from './LabsSelect';

describe('LabsSelect', () => {
  it('stays a native select, with one arrow the reader never hears', () => {
    const onChange = vi.fn();
    const ref = createRef<HTMLSelectElement>();
    const { container } = render(
      <LabsSelect
        ref={ref}
        aria-label="Meter"
        className="field"
        wrapperClassName="wrap"
        value="4/4"
        onChange={(event) => onChange(event.target.value)}
      >
        <option>3/4</option>
        <option>4/4</option>
      </LabsSelect>,
    );

    const select = screen.getByRole('combobox', { name: 'Meter' });
    expect(ref.current).toBe(select);
    expect(select).toHaveClass('field');
    expect(select.parentElement).toHaveClass('wrap');

    const arrows = container.querySelectorAll('.labs-disclosure-chevron');
    expect(arrows).toHaveLength(1);
    expect(arrows[0]).toHaveAttribute('aria-hidden', 'true');

    fireEvent.change(select, { target: { value: '3/4' } });
    expect(onChange).toHaveBeenCalledWith('3/4');
  });
});
