import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import PublicOutlinedIcon from '@mui/icons-material/PublicOutlined';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useMemo, useState, type ReactElement } from 'react';
import { useDebouncedTextDraft } from '../hooks/useDebouncedTextDraft';
import type { EncoreMilestoneDefinition, EncoreMilestoneState, EncoreSong, EncoreSongOnlyMilestone } from '../types';
import { encoreAppHref } from '../routes/encoreAppHash';

function sortTemplate(template: readonly EncoreMilestoneDefinition[]): EncoreMilestoneDefinition[] {
  return [...template].filter((m) => !m.archived).sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label));
}

function MilestoneLabelField(props: {
  label: string;
  isDone: boolean;
  onLabelChange: (label: string) => void;
}): ReactElement {
  const { label, isDone, onLabelChange } = props;
  const { draft, setDraft, focusProps } = useDebouncedTextDraft(label, onLabelChange);
  return (
    <TextField
      variant="standard"
      size="small"
      fullWidth
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      {...focusProps}
      sx={{
        flex: 1,
        minWidth: 0,
        '& .MuiInput-underline:before': { borderBottom: 'none' },
        '& .MuiInput-underline:hover:not(.Mui-disabled):before': { borderBottom: 1, borderColor: 'divider' },
        '& input': {
          fontSize: '0.875rem',
          fontWeight: 500,
          textDecoration: isDone ? 'line-through' : 'none',
          color: isDone ? 'text.secondary' : 'text.primary',
        },
      }}
      slotProps={{
        htmlInput: { 'aria-label': 'Milestone label' }
      }}
    />
  );
}

/**
 * Single milestone row: a primary checkbox cycles `todo` ↔ `done`; a low-key
 * "N/A" affordance toggles between `todo` and `na` so it stays out of the way
 * of normal practice progress.
 */
function MilestoneRow(props: {
  label: string;
  state: EncoreMilestoneState;
  onSetState: (state: EncoreMilestoneState) => void;
  onRemove?: () => void;
  onLabelChange?: (label: string) => void;
}): ReactElement {
  const { label, state, onSetState, onRemove, onLabelChange } = props;
  const isNa = state === 'na';
  const isDone = state === 'done';

  return (
    <Stack
      direction="row"
      spacing={1}
      sx={{
        alignItems: "center",
        py: 0.25,
        opacity: isNa ? 0.55 : 1,
        transition: 'opacity 160ms ease'
      }}>
      <Checkbox
        size="small"
        checked={isDone}
        disabled={isNa}
        onChange={(e) => onSetState(e.target.checked ? 'done' : 'todo')}
        slotProps={{
          input: { 'aria-label': `Mark "${label}" as done` }
        }}
      />
      {onLabelChange ? (
        <MilestoneLabelField label={label} isDone={isDone} onLabelChange={onLabelChange} />
      ) : (
        <Typography
          variant="body2"
          sx={{
            flex: 1,
            minWidth: 0,
            fontWeight: 500,
            textDecoration: isDone ? 'line-through' : 'none',
            color: isDone ? 'text.secondary' : 'text.primary',
          }}
        >
          {label}
        </Typography>
      )}
      <Tooltip
        placement="left"
        title={
          isNa
            ? 'Clear N/A to bring this milestone back so you can check it off or leave it to do.'
            : 'Mark not applicable. Skips this step for this song without counting it done (when the milestone does not apply).'
        }
      >
        <IconButton
          size="small"
          aria-label={
            isNa ? `Clear not applicable for "${label}"` : `Mark "${label}" as not applicable for this song`
          }
          onClick={() => onSetState(isNa ? 'todo' : 'na')}
          sx={{
            flexShrink: 0,
            color: isNa ? 'text.disabled' : 'text.secondary',
            '&:hover': { color: 'text.primary', bgcolor: 'action.hover' },
          }}
        >
          <RemoveCircleOutlineIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Tooltip>
      {onRemove ? (
        <IconButton size="small" aria-label="Remove milestone" onClick={onRemove} sx={{ color: 'text.disabled' }}>
          <CloseIcon fontSize="small" />
        </IconButton>
      ) : null}
    </Stack>
  );
}

export function SongMilestoneChecklist(props: {
  song: EncoreSong;
  milestoneTemplate: readonly EncoreMilestoneDefinition[];
  /** Makes one change to the song. Only a milestone that somebody has set is in it. */
  onChange: (mutate: (now: EncoreSong) => EncoreSong) => void;
}): ReactElement {
  const { song, milestoneTemplate, onChange } = props;
  const [localLabel, setLocalLabel] = useState('');

  const defs = useMemo(() => sortTemplate(milestoneTemplate), [milestoneTemplate]);
  const ownMilestones = song.songOnlyMilestones ?? [];

  const progressOf = (state: EncoreMilestoneState) => ({
    state,
    doneAt: state === 'done' ? new Date().toISOString() : undefined,
  });

  const setTemplateState = (id: string, state: EncoreMilestoneState) =>
    onChange((now) => ({ ...now, milestoneProgress: { ...now.milestoneProgress, [id]: progressOf(state) } }));

  const changeOwn = (mutate: (own: EncoreSongOnlyMilestone[]) => EncoreSongOnlyMilestone[]) =>
    onChange((now) => ({ ...now, songOnlyMilestones: mutate(now.songOnlyMilestones ?? []) }));

  const patchOwn = (id: string, patch: Partial<EncoreSongOnlyMilestone>) =>
    changeOwn((own) => own.map((row) => (row.id === id ? { ...row, ...patch } : row)));

  const addSongOnly = () => {
    const label = localLabel.trim();
    if (!label) return;
    changeOwn((own) => [...own, { id: crypto.randomUUID(), label, state: 'todo' }]);
    setLocalLabel('');
  };

  return (
    <Stack spacing={3}>
      {defs.length === 0 ? (
        <Typography variant="body2" sx={{
          color: "text.secondary"
        }}>
          No global milestones yet. Add them in Settings, or track nuance in your practice journal above.
        </Typography>
      ) : (
        <Stack spacing={0.5}>
          {defs.map((m) => {
            const st = song.milestoneProgress?.[m.id]?.state ?? 'todo';
            return (
              <Stack
                key={m.id}
                direction="row"
                spacing={1}
                sx={{
                  alignItems: "center",
                  width: 1
                }}>
                <Tooltip title="Open this song’s Practice section (global template still edited in Settings)">
                  <IconButton
                    size="small"
                    aria-label="Open Practice section for this song"
                    component="a"
                    href={encoreAppHref({
                      kind: 'song',
                      id: song.id,
                      scrollToElementId: 'encore-song-practice-heading',
                    })}
                    sx={{
                      flexShrink: 0,
                      color: 'text.disabled',
                      '&:hover': { color: 'text.secondary', bgcolor: 'action.hover' },
                    }}
                  >
                    <PublicOutlinedIcon sx={{ fontSize: 18 }} />
                  </IconButton>
                </Tooltip>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <MilestoneRow
                    label={m.label}
                    state={st}
                    onSetState={(s) => setTemplateState(m.id, s)}
                  />
                </Box>
              </Stack>
            );
          })}
        </Stack>
      )}
      <Box>
        <Stack
          direction="row"
          spacing={0.75}
          sx={{
            alignItems: "center",
            mb: 1.25
          }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            Song-only milestones
          </Typography>
          <Tooltip title="Global milestones come from Settings and apply to every song. Song-only steps are extra checklist items for this title only.">
            <IconButton size="small" aria-label="About global vs song-only milestones" sx={{ p: 0.25 }}>
              <InfoOutlinedIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
        </Stack>
        {ownMilestones.length === 0 ? null : (
          <Stack spacing={0.5} sx={{ mb: 1.5 }}>
            {ownMilestones.map((row) => (
              <Stack
                key={row.id}
                direction="row"
                spacing={1}
                sx={{
                  alignItems: "center",
                  width: 1
                }}>
                <Chip size="small" label="Song" variant="outlined" sx={{ flexShrink: 0, fontWeight: 700 }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <MilestoneRow
                    label={row.label}
                    state={row.state}
                    onSetState={(s) => patchOwn(row.id, progressOf(s))}
                    onLabelChange={(label) => patchOwn(row.id, { label })}
                    onRemove={() => changeOwn((own) => own.filter((x) => x.id !== row.id))}
                  />
                </Box>
              </Stack>
            ))}
          </Stack>
        )}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <TextField
            size="small"
            fullWidth
            label="Add a song-only milestone"
            placeholder="e.g. Learn the 8-bar modulate"
            value={localLabel}
            onChange={(e) => setLocalLabel(e.target.value)}
          />
          <Button variant="outlined" size="small" startIcon={<AddIcon />} onClick={addSongOnly} sx={{ flexShrink: 0 }}>
            Add
          </Button>
        </Stack>
      </Box>
    </Stack>
  );
}
