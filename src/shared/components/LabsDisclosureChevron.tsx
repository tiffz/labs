type LabsDisclosureChevronProps = {
  className?: string;
  /** Point up while the menu this arrow belongs to is open. */
  open?: boolean;
};

/**
 * The one arrow for "this opens a menu or a panel".
 *
 * Drawn here rather than taken from an icon set, because the icon sets were why arrows never
 * matched: MUI and Material Symbols pad the shape differently and bring their own size rules, which
 * beat ours. Here the ink is centred and nearly fills the box, so the size and inset you set are
 * the size and inset you see.
 *
 * Points down when expanded; rotate −90° when a section is collapsed.
 */
export default function LabsDisclosureChevron({
  className,
  open = false,
}: LabsDisclosureChevronProps) {
  return (
    <svg
      className={['labs-disclosure-chevron', open ? 'is-open' : '', className]
        .filter(Boolean)
        .join(' ')}
      viewBox="0 0 12 12"
      width="12"
      height="12"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M1 3.5h10L6 8.5z" fill="currentColor" />
    </svg>
  );
}
