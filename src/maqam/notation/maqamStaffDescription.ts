import { spellingAriaLabel } from './maqamAccidentals';
import type { StaffNote } from './maqamStaffDraw';

/** The staff in words, for screen readers. Kept apart from the drawing so naming it loads no VexFlow. */
export function describeStaff(notes: StaffNote[]): string {
  if (notes.length === 0) return 'Empty staff';
  return notes
    .map((note) => `${spellingAriaLabel(note)} ${note.octave}`)
    .join(', ');
}
