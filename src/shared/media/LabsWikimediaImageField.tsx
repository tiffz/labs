import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import { useId, useRef, useState, type ReactElement } from 'react';

import LabsDisclosureChevron from '../components/LabsDisclosureChevron';
import AnchoredPopover from '../components/AnchoredPopover';
import {
  LabsWikimediaImageSearch,
  type LabsWikimediaImageSearchVariant,
} from './LabsWikimediaImageSearch';
import type { LabsWikimediaImageResult } from './labsWikimediaScenic';
import './labsWikimediaImageField.css';

export type LabsWikimediaImageFieldValue = {
  title: string;
  url: string;
  thumbUrl?: string;
  license?: string;
};

export type LabsWikimediaImageFieldPresentation = 'popover' | 'inline';

export type LabsWikimediaImageFieldProps = {
  className?: string;
  variant?: LabsWikimediaImageSearchVariant;
  label?: string;
  value?: LabsWikimediaImageFieldValue | null;
  onSelectImage: (result: LabsWikimediaImageResult) => void;
  onClear?: () => void;
  /** Hint under the closed field (popover) or above search (inline). */
  hint?: string;
  /**
   * `popover` (default): closed trigger opens a nested search popover — fine in a page rail.
   * `inline`: search UI is embedded (use when this field already lives inside a popover).
   */
  presentation?: LabsWikimediaImageFieldPresentation;
};

/**
 * Dense Wikimedia picker: closed state shows a thumbnail (or empty slot); click opens
 * an `AnchoredPopover` with {@link LabsWikimediaImageSearch} — or embed search inline.
 */
export function LabsWikimediaImageField({
  className,
  variant = 'default',
  label = 'Background photo',
  value = null,
  onSelectImage,
  onClear,
  hint,
  presentation = 'popover',
}: LabsWikimediaImageFieldProps): ReactElement {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const panelId = useId();

  const close = (): void => setOpen(false);

  const handleSelect = (result: LabsWikimediaImageResult): void => {
    onSelectImage(result);
    close();
  };

  const thumbSrc = value?.thumbUrl || value?.url || null;

  const rootClassName = [
    'labs-wikimedia-field',
    variant !== 'default' ? `labs-wikimedia-field--${variant}` : '',
    presentation === 'inline' ? 'labs-wikimedia-field--inline' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const search = (
    <LabsWikimediaImageSearch
      variant={variant}
      showHeading={false}
      onSelectImage={handleSelect}
    />
  );

  if (presentation === 'inline') {
    return (
      <div className={rootClassName} data-testid="labs-wikimedia-field" data-variant={variant}>
        <span className="labs-wikimedia-field__label" id={`${panelId}-label`}>
          {label}
        </span>
        {value ? (
          <div className="labs-wikimedia-field__current" data-testid="labs-wikimedia-field-current">
            <span className="labs-wikimedia-field__preview" aria-hidden>
              {thumbSrc ? (
                <img
                  src={thumbSrc}
                  alt=""
                  className="labs-wikimedia-field__thumb"
                  data-testid="labs-wikimedia-field-thumb"
                />
              ) : null}
            </span>
            <span className="labs-wikimedia-field__meta">
              <span className="labs-wikimedia-field__title">{value.title}</span>
              {value.license ? (
                <span className="labs-wikimedia-field__license">{value.license}</span>
              ) : null}
            </span>
            {onClear ? (
              <button
                type="button"
                className="labs-wikimedia-field__clear"
                onClick={onClear}
                data-testid="labs-wikimedia-field-clear"
              >
                Remove
              </button>
            ) : null}
          </div>
        ) : null}
        {hint ? <p className="labs-wikimedia-field__hint">{hint}</p> : null}
        <div className="labs-wikimedia-field__inline-search" data-testid="labs-wikimedia-field-inline">
          {search}
        </div>
      </div>
    );
  }

  return (
    <div className={rootClassName} data-testid="labs-wikimedia-field" data-variant={variant}>
      <span className="labs-wikimedia-field__label" id={`${panelId}-label`}>
        {label}
      </span>
      <div className="labs-wikimedia-field__row">
        <button
          ref={triggerRef}
          type="button"
          id={`${panelId}-trigger`}
          className={[
            'labs-wikimedia-field__trigger',
            open ? 'labs-wikimedia-field__trigger--open' : '',
            value ? '' : 'labs-wikimedia-field__trigger--empty',
          ]
            .filter(Boolean)
            .join(' ')}
          aria-labelledby={`${panelId}-label ${panelId}-trigger`}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          data-testid="labs-wikimedia-field-trigger"
          onClick={() => setOpen((wasOpen) => !wasOpen)}
        >
          <span className="labs-wikimedia-field__preview">
            {thumbSrc ? (
              <img
                src={thumbSrc}
                alt=""
                className="labs-wikimedia-field__thumb"
                data-testid="labs-wikimedia-field-thumb"
              />
            ) : (
              <ImageOutlinedIcon className="labs-wikimedia-field__placeholder" fontSize="small" />
            )}
          </span>
          {' '}
          <span className="labs-wikimedia-field__meta">
            {value ? (
              <>
                <span className="labs-wikimedia-field__title">{value.title}</span>
                {value.license ? (
                  <>
                    {' '}
                    <span className="labs-wikimedia-field__license">{value.license}</span>
                  </>
                ) : null}
              </>
            ) : (
              <span className="labs-wikimedia-field__empty-copy">Wikimedia Commons</span>
            )}
          </span>
          <LabsDisclosureChevron className="labs-wikimedia-field__chevron" />
        </button>
        {value && onClear ? (
          <button
            type="button"
            className="labs-wikimedia-field__clear"
            onClick={onClear}
            data-testid="labs-wikimedia-field-clear"
          >
            Remove
          </button>
        ) : null}
      </div>
      {hint ? <p className="labs-wikimedia-field__hint">{hint}</p> : null}

      <AnchoredPopover
        open={open}
        anchorEl={triggerRef.current}
        onClose={close}
        placement="bottom-start"
        paperClassName={[
          'labs-wikimedia-field__menu',
          variant === 'sketchy' ? 'labs-wikimedia-field__menu--sketchy' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        disableRestoreFocus
        disableScrollLock
        marginThreshold={12}
        transitionDuration={0}
      >
        <div
          id={panelId}
          role="dialog"
          aria-label={`${label} search`}
          className="labs-wikimedia-field__menu-body"
          data-testid="labs-wikimedia-field-menu"
        >
          {search}
        </div>
      </AnchoredPopover>
    </div>
  );
}
