import CheckIcon from '@mui/icons-material/Check';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import IconButton from '@mui/material/IconButton';
import type { ReactElement } from 'react';

import type { ComicBubbleKind, ComicSpeechBubble } from '../types';

const BUBBLE_STYLES: Array<{ kind: ComicBubbleKind; label: string }> = [
  { kind: 'speech', label: 'Speech' },
  { kind: 'rect-speech', label: 'Rect speech' },
  { kind: 'thought', label: 'Thought' },
  { kind: 'whisper', label: 'Whisper' },
  { kind: 'caption', label: 'Caption' },
  { kind: 'floating', label: 'Floating' },
  { kind: 'sfx', label: 'SFX' },
];

const BUBBLE_FONTS: Array<{ label: string; value: string }> = [
  { label: 'Hand', value: "'Caveat', 'Comic Neue', 'Segoe Print', sans-serif" },
  { label: 'Comic', value: "'Comic Neue', 'Chalkboard SE', 'Comic Sans MS', sans-serif" },
  { label: 'Clean', value: "'Space Grotesk', system-ui, sans-serif" },
  { label: 'Serif', value: "'Newsreader', Georgia, serif" },
  { label: 'Mono', value: "'IBM Plex Mono', ui-monospace, monospace" },
];

const FILL_CYCLE: Array<{ value: string; label: string }> = [
  { value: '#ffffff', label: 'White fill' },
  { value: '#faf5ec', label: 'Cream fill' },
  { value: 'transparent', label: 'Clear fill' },
];

export type BubbleEditBarProps = {
  bubble: ComicSpeechBubble;
  activeInkColor?: string;
  onUpdate: (patch: Partial<ComicSpeechBubble>) => void;
  onDelete: () => void;
  onDone: () => void;
};

/** Floating inline lettering bar so bubbles can be edited directly on phone & desktop canvases. */
export function BubbleEditBar({
  bubble,
  activeInkColor = '#171717',
  onUpdate,
  onDelete,
  onDone,
}: BubbleEditBarProps): ReactElement {
  const fontVal = BUBBLE_FONTS.some((f) => f.value === bubble.fontFamily)
    ? bubble.fontFamily
    : BUBBLE_FONTS[0]!.value;
  const inkVal = /^#[0-9a-fA-F]{6}$/.test(bubble.textColor) ? bubble.textColor : '#171717';
  const fillIdx = FILL_CYCLE.findIndex((f) => f.value.toLowerCase() === (bubble.fillColor || '#ffffff').toLowerCase());
  const nextFill = FILL_CYCLE[(fillIdx + 1) % FILL_CYCLE.length]!;
  const currentFillLabel = fillIdx >= 0 ? FILL_CYCLE[fillIdx]!.label : 'Custom fill';

  const handleStyleChange = (nextKind: ComicBubbleKind): void => {
    const noTail = nextKind === 'caption' || nextKind === 'sfx' || nextKind === 'floating';
    const patch: Partial<ComicSpeechBubble> = { kind: nextKind };
    if (noTail) {
      patch.tailX = undefined;
      patch.tailY = undefined;
    } else if (bubble.tailX == null || bubble.tailY == null) {
      patch.tailX = Math.round(bubble.x - 55);
      patch.tailY = Math.round(bubble.y + Math.round(bubble.height * 0.5) + 42);
    }
    if (nextKind === 'floating') {
      patch.fillColor = 'transparent';
    } else if (bubble.fillColor === 'transparent') {
      patch.fillColor = nextKind === 'caption' ? '#fff7d6' : '#ffffff';
    }
    onUpdate(patch);
  };

  return (
    <div
      className="lyrefly-bubble-edit-bar"
      role="region"
      aria-label="Edit selected speech bubble"
      data-testid="lyrefly-bubble-edit-bar"
    >
      <textarea
        rows={bubble.text.includes('\n') || bubble.text.length > 26 ? 2 : 1}
        className="lyrefly-bubble-edit-bar__input"
        aria-label="Speech bubble text"
        value={bubble.text}
        placeholder="Type dialogue…"
        onChange={(e) => onUpdate({ text: e.target.value })}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') {
            e.preventDefault();
            onDone();
          }
        }}
        data-testid="lyrefly-bubble-inline-input"
      />
      <select
        className="lyrefly-bubble-edit-bar__select"
        aria-label="Bubble style"
        value={bubble.kind}
        onChange={(e) => handleStyleChange(e.target.value as ComicBubbleKind)}
      >
        {BUBBLE_STYLES.map((s) => (
          <option key={s.kind} value={s.kind}>
            {s.label}
          </option>
        ))}
      </select>
      <select
        className="lyrefly-bubble-edit-bar__select"
        aria-label="Bubble font"
        value={fontVal}
        onChange={(e) => onUpdate({ fontFamily: e.target.value })}
      >
        {BUBBLE_FONTS.map((f) => (
          <option key={f.label} value={f.value}>
            {f.label}
          </option>
        ))}
      </select>
      <div className="lyrefly-bubble-edit-bar__actions" data-testid="lyrefly-selected-bubble-editor">
        <span className="lyrefly-color-well" style={{ backgroundColor: inkVal }} title="Bubble ink & text color">
          <input
            type="color"
            className="lyrefly-color-well__input"
            aria-label="Bubble ink color"
            value={inkVal}
            onChange={(e) => onUpdate({ textColor: e.target.value, strokeColor: e.target.value })}
            data-testid="lyrefly-bubble-ink-color"
          />
        </span>
        <button
          type="button"
          className="lyrefly-studio-chip"
          title="Match active ink color"
          onClick={() => onUpdate({ textColor: activeInkColor, strokeColor: activeInkColor })}
          data-testid="lyrefly-bubble-match-ink"
        >
          Ink
        </button>
        {bubble.kind !== 'floating' && bubble.kind !== 'sfx' ? (
          <button
            type="button"
            className="lyrefly-studio-chip"
            aria-label={`Bubble fill: ${currentFillLabel}. Click to switch.`}
            title={`Switch to ${nextFill.label.toLowerCase()}`}
            onClick={() => onUpdate({ fillColor: nextFill.value })}
            data-testid="lyrefly-bubble-fill-cycle"
          >
            {bubble.fillColor === 'transparent' ? 'Clear' : bubble.fillColor.toLowerCase() === '#faf5ec' ? 'Cream' : 'Fill'}
          </button>
        ) : null}
        <button
          type="button"
          className="lyrefly-studio-chip"
          aria-label="Smaller text"
          onClick={() => onUpdate({ fontSize: Math.max(16, Math.round(bubble.fontSize - 4)) })}
        >
          A-
        </button>
        <button
          type="button"
          className="lyrefly-studio-chip"
          aria-label="Larger text"
          onClick={() => {
            const nextSize = Math.min(96, Math.round(bubble.fontSize + 4));
            onUpdate({
              fontSize: nextSize,
              width: Math.max(bubble.width, Math.round(nextSize * 7.8)),
              height: Math.max(bubble.height, Math.round(nextSize * 3.4)),
            });
          }}
        >
          A+
        </button>
        <IconButton
          size="small"
          color="error"
          aria-label="Delete bubble"
          onClick={onDelete}
        >
          <DeleteOutlineIcon fontSize="small" />
        </IconButton>
        <IconButton
          size="small"
          aria-label="Done editing bubble"
          onClick={onDone}
          data-testid="lyrefly-bubble-edit-done"
        >
          <CheckIcon fontSize="small" />
        </IconButton>
      </div>
    </div>
  );
}
