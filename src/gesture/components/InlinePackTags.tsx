import { useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react';
import type React from 'react';
import Autocomplete, { createFilterOptions } from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';
import AppTooltip from '../../shared/components/AppTooltip';
import {
  collectGestureTagAutocompleteOptions,
  GESTURE_NSFW_TAG_TOOLTIP,
  isGestureNsfwTag,
  normalizeGestureTags,
} from '../drive/gesturePackTags';
import { registerGestureLocalTags } from '../drive/gestureTagRegistry';
import { useDelayedSave } from '../../shared/hooks/useDelayedSave';
import { useSyncedDraft } from '../../shared/hooks/useSyncedDraft';
import { useLabsUndo } from '../../shared/undo/LabsUndoContext';
import { updatePackMetadataUndoable } from '../undo/gestureUndoableMutations';
import type { GesturePack } from '../types';
import { highlightGestureTagMatch } from './highlightGestureTagMatch';

const filterTagOptions = createFilterOptions<string>({
  trim: true,
  matchFrom: 'start',
  ignoreCase: true,
  limit: 12,
});

const PERSIST_DEBOUNCE_MS = 350;

type InlinePackTagsProps = {
  pack: GesturePack;
  allTags: string[];
  onUpdated?: (pack: GesturePack) => void;
  onError?: (message: string) => void;
  disabled?: boolean;
};

export default function InlinePackTags({
  pack,
  allTags,
  onUpdated,
  onError,
  disabled,
}: InlinePackTagsProps): React.ReactElement {
  const [adding, setAdding] = useState(false);
  const { push } = useLabsUndo();
  // Joined, so a saved change compares equal to the draft and the tags follow the pack again.
  const savedTags = normalizeGestureTags(pack.tags ?? []).join('\0');
  const [draftTags, setDraftTags] = useSyncedDraft(savedTags, pack.id);
  const localTags = useMemo(() => (draftTags ? draftTags.split('\0') : []), [draftTags]);
  const [inputValue, setInputValue] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const { saves } = useDelayedSave(PERSIST_DEBOUNCE_MS);
  const commitLockRef = useRef(false);

  const tagOptions = useMemo(
    () => collectGestureTagAutocompleteOptions(allTags, localTags),
    [allTags, localTags],
  );

  useEffect(() => {
    if (!adding) return;
    const input = rootRef.current?.querySelector<HTMLInputElement>(
      '.gesture-pack-tags-inline-field input',
    );
    input?.focus();
  }, [adding]);

  const persistTags = useCallback(
    async (nextTags: string[]) => {
      try {
        const { updated, commit } = await updatePackMetadataUndoable(null, pack.id, {
          tags: nextTags,
        });
        if (commit) push(commit);
        onUpdated?.(updated);
      } catch (e) {
        setDraftTags(savedTags);
        onError?.(e instanceof Error ? e.message : 'Could not update tags.');
      }
    },
    [onError, onUpdated, pack.id, push, savedTags, setDraftTags],
  );

  const applyTags = useCallback(
    (nextTags: string[]) => {
      const normalized = normalizeGestureTags(nextTags);
      if (normalized.join('\0') === draftTags) return;
      setDraftTags(normalized.join('\0'));
      registerGestureLocalTags(normalized);
      saves.schedule(pack.id, () => persistTags(normalized));
    },
    [draftTags, pack.id, persistTags, saves, setDraftTags],
  );

  const removeTag = useCallback(
    (tag: string) => {
      applyTags(localTags.filter((entry) => entry !== tag));
    },
    [applyTags, localTags],
  );

  const addTag = useCallback(
    (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      applyTags([...localTags, trimmed]);
    },
    [applyTags, localTags],
  );

  const startAdding = useCallback(() => {
    if (disabled) return;
    setAdding(true);
  }, [disabled]);

  const stopAdding = useCallback(() => {
    commitLockRef.current = false;
    setAdding(false);
    setInputValue('');
    saves.flush();
  }, [saves]);

  const commitInput = useCallback(() => {
    if (commitLockRef.current) return;
    if (inputValue.trim()) addTag(inputValue);
    stopAdding();
  }, [addTag, inputValue, stopAdding]);

  return (
    <div ref={rootRef} className="gesture-inline-tags" aria-label="Collection tags">
      {localTags.map((tag) => {
        const chip = (
          <span
            key={tag}
            className={`gesture-pack-tag-chip${isGestureNsfwTag(tag) ? ' gesture-pack-tag-chip--nsfw' : ''}`}
          >
            {tag}
            <button
              type="button"
              className="gesture-pack-tag-remove"
              aria-label={`Remove tag ${tag}`}
              onClick={() => removeTag(tag)}
              disabled={disabled}
            >
              ×
            </button>
          </span>
        );
        return isGestureNsfwTag(tag) ? (
          <AppTooltip key={tag} title={GESTURE_NSFW_TAG_TOOLTIP} placement="top">
            {chip}
          </AppTooltip>
        ) : (
          chip
        );
      })}
      {adding ? (
        <Autocomplete
          freeSolo
          autoHighlight
          openOnFocus
          disableClearable
          size="small"
          className="gesture-pack-tags-inline-field"
          options={tagOptions}
          inputValue={inputValue}
          disabled={disabled}
          filterOptions={filterTagOptions}
          onInputChange={(_event, nextValue, reason) => {
            // Ignore empty clears after select; blocking all "reset" breaks the first keystroke in freeSolo.
            if (reason === 'reset' && nextValue === '') return;
            setInputValue(nextValue);
          }}
          onChange={(_event: SyntheticEvent, value: string | null) => {
            if (!value) return;
            commitLockRef.current = true;
            addTag(value);
            stopAdding();
          }}
          onClose={(_event, reason) => {
            if (reason === 'escape') stopAdding();
            if (reason === 'blur') commitInput();
          }}
          slotProps={{
            clearIndicator: { sx: { display: 'none' } },
            popupIndicator: { sx: { display: 'none' } },
            popper: {
              className: 'gesture-pack-tags-popper',
              placement: 'bottom-start',
            },
            paper: { className: 'gesture-pack-tags-menu', elevation: 0 },
            listbox: { className: 'gesture-pack-tags-listbox' },
          }}
          renderOption={(props, option) => {
            // MUI Autocomplete passes `key` on li props; omit before spread.
            // eslint-disable-next-line react/prop-types -- MUI li props include key
            const { key, ...optionProps } = props as React.HTMLAttributes<HTMLLIElement> & {
              key?: string;
            };
            const nsfwOption = isGestureNsfwTag(option);
            return (
              <li
                key={key ?? option}
                {...optionProps}
                title={nsfwOption ? GESTURE_NSFW_TAG_TOOLTIP : undefined}
                className={`gesture-pack-tags-option${nsfwOption ? ' gesture-pack-tags-option--nsfw' : ''}${optionProps.className ? ` ${optionProps.className}` : ''}`}
              >
                <span className="gesture-pack-tags-option-label">
                  {highlightGestureTagMatch(option, inputValue)}
                </span>
              </li>
            );
          }}
          renderInput={(params) => {
            const { onKeyDown: autocompleteKeyDown, ...inputProps } = params.slotProps.htmlInput;
            return (
              <TextField
                {...params}
                variant="standard"
                hiddenLabel
                placeholder="Add tag"
                className="gesture-pack-tags-inline-input"
                slotProps={{
                  ...params.slotProps,

                  htmlInput: {
                    ...inputProps,
                    'aria-label': 'Add collection tag',
                    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
                      autocompleteKeyDown?.(event);
                      if (event.key === 'Enter' && inputValue.trim()) {
                        event.preventDefault();
                        commitLockRef.current = true;
                        addTag(inputValue);
                        stopAdding();
                      } else if (event.key === 'Escape') {
                        stopAdding();
                      }
                    },
                  }
                }}
              />
            );
          }}
        />
      ) : (
        <button
          type="button"
          className="gesture-pack-tag-add"
          onClick={startAdding}
          disabled={disabled}
        >
          + Tag
        </button>
      )}
    </div>
  );
}
