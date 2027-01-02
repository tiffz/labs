import { useRef, type CSSProperties, type KeyboardEvent, type ReactElement } from 'react';

import { lyreflyTabId, lyreflyTabPanelId } from './lyreflyTabUtils';

export type LyreflyTabOption<T extends string> = {
  value: T;
  label: string;
  testId?: string;
};

export type LyreflyTabStripProps<T extends string> = {
  idPrefix: string;
  ariaLabel: string;
  value: T;
  tabs: readonly LyreflyTabOption<T>[];
  onChange: (next: T) => void;
  style?: CSSProperties;
};

/**
 * Accessible WAI-ARIA tablist with roving tabindex and ArrowLeft/ArrowRight/Home/End navigation
 * (selection follows focus). Pair each panel with `role="tabpanel"` and `aria-labelledby={lyreflyTabId(...)}`.
 */
export function LyreflyTabStrip<T extends string>({
  idPrefix,
  ariaLabel,
  value,
  tabs,
  onChange,
  style,
}: LyreflyTabStripProps<T>): ReactElement {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number): void => {
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    else return;

    e.preventDefault();
    const target = tabs[nextIdx];
    if (!target) return;
    onChange(target.value);
    refs.current[nextIdx]?.focus();
  };

  return (
    <div className="lyrefly-tab-strip" role="tablist" aria-label={ariaLabel} style={style}>
      {tabs.map((tab, idx) => {
        const selected = tab.value === value;
        return (
          <button
            key={tab.value}
            ref={(el) => {
              refs.current[idx] = el;
            }}
            id={lyreflyTabId(idPrefix, tab.value)}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={lyreflyTabPanelId(idPrefix, tab.value)}
            tabIndex={selected ? 0 : -1}
            className={`lyrefly-tab-btn ${selected ? 'lyrefly-tab-btn--active' : ''}`}
            onClick={() => onChange(tab.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            data-testid={tab.testId}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
