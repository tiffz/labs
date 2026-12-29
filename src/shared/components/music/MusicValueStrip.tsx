import type { ReactNode } from 'react';
import { useState } from 'react';
import { formatSongKeyButtonLabel } from '../../music/songKeyFormat';
import AnchoredPopover from '../AnchoredPopover';
import LabsDisclosureChevron from '../LabsDisclosureChevron';
import BpmInput from './BpmInput';
import { KeyInputPicker } from './KeyInputPicker';
import '../labsMenuItem.css';
import './musicValueStrip.css';

type MusicValueStripProps = {
  /** Names the group for a screen reader. */
  label: string;
  className?: string;
  children: ReactNode;
};

/**
 * Tempo, key and meter in a phone's bar: each cell shows its value and opens its picker.
 *
 * The steppers, ½× and 2×, dice and locks that sit beside these values on a desktop live in the
 * pickers, where there is room to tap them. For a plain list, put a `LabsSelect` with the class
 * `music-value-cell` in the strip.
 */
export default function MusicValueStrip({
  label,
  className,
  children,
}: MusicValueStripProps) {
  return (
    <div
      className={['music-value-strip', className].filter(Boolean).join(' ')}
      role="group"
      aria-label={label}
    >
      {children}
    </div>
  );
}

/** A picker clears the screen's edge by this much, less than the 12px gutter a strip starts at. */
const SCREEN_MARGIN_PX = 8;

type PickerPlace = { anchor: HTMLElement; width?: number };

/** A picker is as wide as its strip. On a tablet the strip is long, so it opens under the cell. */
function pickerPlace(cell: HTMLElement): PickerPlace {
  const strip = cell.closest<HTMLElement>('.music-value-strip');
  if (!strip || strip.offsetWidth < 300 || strip.offsetWidth > 440) return { anchor: cell };
  return { anchor: strip, width: strip.offsetWidth };
}

type CellProps = {
  /** What the value is, such as "Tempo". Names the cell and its picker. */
  name: string;
  /** The value in words, for a screen reader. */
  spoken: string;
  /** Kept when the song is randomized. The cell shows a lock, since the picker hides the button. */
  locked?: boolean;
  disabled?: boolean;
};

function CellButton({
  name,
  spoken,
  locked = false,
  disabled = false,
  open,
  onOpen,
  children,
}: CellProps & {
  open: boolean;
  onOpen: (place: PickerPlace) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="music-value-cell"
      aria-label={`${name}, ${spoken}${locked ? ', locked' : ''}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      disabled={disabled}
      onClick={(event) => onOpen(pickerPlace(event.currentTarget))}
    >
      <span className="music-value-cell__value">
        {locked ? (
          <span
            className="material-symbols-outlined music-value-cell__lock"
            aria-hidden="true"
          >
            lock
          </span>
        ) : null}
        {children}
      </span>
      <LabsDisclosureChevron open={open} />
    </button>
  );
}

type MusicValueCellProps = CellProps & {
  /** What the cell shows. */
  value: ReactNode;
  /** The picker. A function gets `close`, for a choice that finishes the job. */
  children: ReactNode | ((close: () => void) => ReactNode);
};

/** A cell whose picker is the app's own. */
export function MusicValueCell({ value, children, ...cell }: MusicValueCellProps) {
  const [place, setPlace] = useState<PickerPlace>();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <CellButton
        {...cell}
        open={open}
        onOpen={(next) => {
          setPlace(next);
          setOpen(true);
        }}
      >
        {value}
      </CellButton>
      <AnchoredPopover
        open={open && !cell.disabled}
        anchorEl={place?.anchor}
        onClose={close}
        marginThreshold={SCREEN_MARGIN_PX}
        paperClassName="music-value-picker"
        slotProps={{
          paper: { role: 'dialog', 'aria-label': cell.name, style: { width: place?.width } },
        }}
      >
        {typeof children === 'function' ? children(close) : children}
      </AnchoredPopover>
    </>
  );
}

type TempoCellProps = Pick<CellProps, 'locked' | 'disabled'> & {
  bpm: number;
  onChange: (bpm: number) => void;
  min: number;
  max: number;
  dropdownClassName?: string;
  sliderClassName?: string;
  /** `MusicValueAction` rows under the picker. */
  children?: ReactNode;
};

export function TempoCell({
  bpm,
  onChange,
  min,
  max,
  dropdownClassName,
  sliderClassName,
  children,
  ...cell
}: TempoCellProps) {
  return (
    <MusicValueCell
      {...cell}
      name="Tempo"
      spoken={`${bpm} bpm`}
      value={
        <>
          {bpm} <span className="music-value-cell__unit">bpm</span>
        </>
      }
    >
      <BpmInput
        value={bpm}
        onChange={onChange}
        min={min}
        max={max}
        layout="block"
        presetPanel="inline"
        className="music-value-tempo"
        dropdownClassName={dropdownClassName}
        sliderClassName={sliderClassName}
      />
      {children}
    </MusicValueCell>
  );
}

type KeyCellProps = Pick<CellProps, 'locked' | 'disabled'> & {
  songKey: string;
  onChange: (key: string) => void;
  dropdownClassName?: string;
  /** `MusicValueAction` rows under the keys. */
  children?: ReactNode;
};

export function KeyCell({
  songKey,
  onChange,
  dropdownClassName,
  children,
  ...cell
}: KeyCellProps) {
  const [place, setPlace] = useState<PickerPlace>();
  const [open, setOpen] = useState(false);
  const label = formatSongKeyButtonLabel(songKey);
  return (
    <>
      <CellButton
        {...cell}
        name="Key"
        spoken={label}
        open={open}
        onOpen={(next) => {
          setPlace(next);
          setOpen(true);
        }}
      >
        {label}
      </CellButton>
      <KeyInputPicker
        open={open}
        anchorEl={place?.anchor ?? null}
        dropdownWidthPx={place?.width}
        marginThreshold={SCREEN_MARGIN_PX}
        onClose={() => setOpen(false)}
        value={songKey}
        onChange={onChange}
        dropdownClassName={['music-value-key-picker', dropdownClassName].filter(Boolean).join(' ')}
        footer={children}
      />
    </>
  );
}

type MusicValueActionProps = {
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
};

/** A row under a picker, such as "Random tempo". It leaves the picker open, so you can tap again. */
export function MusicValueAction({
  icon,
  onClick,
  disabled,
  children,
}: MusicValueActionProps) {
  return (
    <button
      type="button"
      className="labs-menu-item"
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
      {children}
    </button>
  );
}
