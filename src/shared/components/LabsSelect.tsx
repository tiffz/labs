import type { ComponentPropsWithRef } from 'react';
import LabsDisclosureChevron from './LabsDisclosureChevron';
import './labsSelect.css';

export type LabsSelectProps = ComponentPropsWithRef<'select'> & {
  /** Class on the wrapper that holds the select and its arrow. Use it for width and margins. */
  wrapperClassName?: string;
};

/**
 * A native `<select>` with the shared arrow.
 *
 * It keeps the platform's own list, which is best on a phone. It replaces only the arrow, which
 * every browser draws at its own size and pushes against the edge. `className` styles the field.
 */
export default function LabsSelect({
  wrapperClassName,
  className,
  children,
  ...rest
}: LabsSelectProps) {
  return (
    <span
      className={['labs-select', wrapperClassName].filter(Boolean).join(' ')}
    >
      <select
        {...rest}
        className={['labs-select__field', className].filter(Boolean).join(' ')}
      >
        {children}
      </select>
      <LabsDisclosureChevron />
    </span>
  );
}
