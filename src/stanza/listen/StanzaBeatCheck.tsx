/**
 * "Does the click line up?" (beta): one question at a time under the video.
 *
 * Owns: the wording and which question shows.
 * Does not own: playback, volume or saving. The parent lowers the video while this is open.
 */
import { useEffect, useRef, useState } from 'react';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import CloseIcon from '@mui/icons-material/Close';
import ReplayIcon from '@mui/icons-material/Replay';
import AppTooltip from '../../shared/components/AppTooltip';
import {
  BEAT_FIX_NUDGE_SEC,
  canFix,
  type StanzaBeatFix,
  type StanzaBeatGrid,
} from './stanzaBeatFixes';

export interface StanzaBeatCheckProps {
  grid: StanzaBeatGrid;
  /** Hits fall half a beat over nearly as hard: open the fixes at once. */
  unsure: boolean;
  /** At a later part: early and late now change the tempo. */
  later: boolean;
  onFix: (fix: StanzaBeatFix) => void;
  /** Go to a later part of the song; early and late then change the tempo. */
  onCheckLater: () => void;
  onReplay: () => void;
  onYes: () => void;
  /** Leave without an answer. */
  onClose: () => void;
  onTapInstead: () => void;
}

const FIXES: { fix: StanzaBeatFix; label: string }[] = [
  { fix: 'half', label: 'Too many clicks' },
  { fix: 'double', label: 'Too few clicks' },
  { fix: 'between', label: 'Between beats' },
  { fix: 'early', label: 'Click is early' },
  { fix: 'late', label: 'Click is late' },
];

export default function StanzaBeatCheck({
  grid,
  unsure,
  later,
  onFix,
  onCheckLater,
  onReplay,
  onYes,
  onClose,
  onTapInstead,
}: StanzaBeatCheckProps) {
  const [fixing, setFixing] = useState(unsure);
  const [said, setSaid] = useState<string | null>(null);
  /** Early and late presses so far, so each press says something new. */
  const [nudges, setNudges] = useState(0);
  const [halfBeat, setHalfBeat] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const headingRef = useRef<HTMLParagraphElement | null>(null);
  const firstFixRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    // The button pressed to get here is gone: without this, keyboard focus falls to the page.
    if (document.activeElement === document.body)
      headingRef.current?.focus({ preventScroll: true });
    // Opened from far down a phone page, the song itself would be off screen.
    const video = document.querySelector('.stanza-video-column');
    if (video && video.getBoundingClientRect().top < 0)
      video.scrollIntoView({ block: 'start' });
  }, []);
  useEffect(() => {
    if (!fixing) return;
    if (document.activeElement === document.body)
      firstFixRef.current?.focus({ preventScroll: true });
    rootRef.current?.scrollIntoView({ block: 'nearest' });
  }, [fixing]);

  const press = (fix: StanzaBeatFix) => {
    onFix(fix);
    if (fix === 'half') setSaid('Half as many clicks.');
    else if (fix === 'double') setSaid('Twice as many clicks.');
    else if (fix === 'between') {
      setSaid(halfBeat ? 'Moved back half a beat.' : 'Moved half a beat.');
      setHalfBeat(!halfBeat);
    } else {
      const next = nudges + (fix === 'early' ? 1 : -1);
      setNudges(next);
      const ms = Math.round(Math.abs(next) * BEAT_FIX_NUDGE_SEC * 1000);
      setSaid(
        later
          ? 'Tempo changed a little.'
          : ms === 0
            ? 'Back where it started.'
            : `Moved ${ms} ms ${next > 0 ? 'later' : 'earlier'}.`
      );
    }
  };
  const bpm = `${grid.bpm.toFixed(later ? 2 : 1)} BPM.`;

  return (
    <div className="stanza-beat-check" ref={rootRef}>
      <div className="stanza-beat-check__head">
        <div className="stanza-beat-check__words">
          <p
            ref={headingRef}
            tabIndex={-1}
            className="stanza-beat-check__question"
          >
            {fixing ? 'What do you hear?' : 'Does the click line up?'}
          </p>
          <p className="stanza-beat-check__note" aria-live="polite">
            {said
              ? `${bpm} ${said}`
              : unsure
                ? 'This one may be half a beat off. Listen for it.'
                : `${bpm} Video turned down so you can hear the click.`}
          </p>
        </div>
        <div className="stanza-beat-check__answers">
          <AppTooltip title="Back 10 seconds">
            <IconButton aria-label="Back 10 seconds" onClick={onReplay}>
              <ReplayIcon fontSize="small" />
            </IconButton>
          </AppTooltip>
          {fixing ? null : (
            <Button
              color="inherit"
              className="stanza-btn-pill"
              onClick={() => setFixing(true)}
            >
              Not quite
            </Button>
          )}
          <Button
            variant="contained"
            disableElevation
            className="stanza-btn-pill"
            onClick={onYes}
          >
            {fixing ? 'It lines up' : 'Yes'}
          </Button>
          <AppTooltip title="Close">
            <IconButton aria-label="Close click check" onClick={onClose}>
              <CloseIcon fontSize="small" />
            </IconButton>
          </AppTooltip>
        </div>
      </div>
      {fixing ? (
        <div className="stanza-beat-check__fixes">
          {FIXES.map(({ fix, label }, i) => (
            <Button
              key={fix}
              ref={i === 0 ? firstFixRef : undefined}
              variant="outlined"
              color="inherit"
              className="stanza-btn-soft-outline"
              // Not `disabled`: that drops keyboard focus to the page.
              aria-disabled={!canFix(grid, fix)}
              onClick={() => {
                if (canFix(grid, fix)) press(fix);
                else setSaid('That is as far as the tempo goes.');
              }}
            >
              {label}
            </Button>
          ))}
          <Button
            variant="outlined"
            color="inherit"
            className="stanza-btn-soft-outline"
            onClick={() => {
              onCheckLater();
              setNudges(0);
              setSaid('Later in the song. Does it still line up?');
            }}
          >
            Check later part
          </Button>
          <Button
            color="inherit"
            className="stanza-btn-pill stanza-beat-check__tap"
            onClick={onTapInstead}
          >
            None of these? Tap it
          </Button>
        </div>
      ) : null}
    </div>
  );
}
