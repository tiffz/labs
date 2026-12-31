import HelpOutlineIcon from '@mui/icons-material/HelpOutlined';
import CloudIcon from '@mui/icons-material/Cloud';
import LaptopMacIcon from '@mui/icons-material/LaptopMac';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { alpha, useTheme } from '@mui/material/styles';
import { useState, type ReactElement } from 'react';
import { richTextPlainText } from '../../shared/utils/richTextContent';
import { placeOf, type ShownQuestion } from '../context/useOpenQuestions';
import type { QuestionAnswer } from '../db/libraryWrites';
import {
  encoreDialogActionsSx,
  encoreDialogContentSx,
  encoreDialogTitleSx,
  encoreHairline,
  encoreShadowLift,
} from '../theme/encoreUiTokens';
import type { EncoreMilestoneState } from '../types';
import { sameJson } from '../utils/sameJson';
import { formatShortDate } from './libraryScreenHelpers';

type Choice = QuestionAnswer['keep'];

/** What the person picked, and between which two values. */
interface Pick {
  keep: Choice;
  between: [here: unknown, onDrive: unknown];
}

const KIND_LABEL = { song: 'Song', performance: 'Performance' };

const MILESTONE_LABEL: Record<EncoreMilestoneState, string> = { todo: 'To do', done: 'Done', na: 'N/A' };

/** A stored value as a person would write it. */
function valueText(value: unknown, field: string | undefined): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (field === 'state') return MILESTONE_LABEL[value as EncoreMilestoneState];
  if (field === 'date') return formatShortDate(String(value));
  // Without its tags, two paragraphs would run into each other.
  return richTextPlainText(String(value ?? '').replace(/<\/(?:p|li)>|<br\s*\/?>/gi, ' $&')) || 'Empty';
}

function ChoiceCard(props: {
  selected: boolean;
  onClick: () => void;
  side: Choice;
  value: string;
}): ReactElement {
  const theme = useTheme();
  const { selected, onClick, side, value } = props;
  const Icon = side === 'here' ? LaptopMacIcon : CloudIcon;
  const heading = side === 'here' ? 'Keep this device' : 'Use Drive';
  const accent = selected ? theme.palette.primary.main : theme.palette.divider;
  return (
    <ButtonBase
      onClick={onClick}
      aria-pressed={selected}
      sx={{
        flex: 1,
        minWidth: 0,
        textAlign: 'left',
        borderRadius: 2,
        border: `1.5px solid ${accent}`,
        bgcolor: selected ? alpha(theme.palette.primary.main, 0.08) : 'background.paper',
        px: 1.25,
        py: 1,
        transition: 'background-color 120ms ease, border-color 120ms ease',
        '&:hover': {
          bgcolor: selected ? alpha(theme.palette.primary.main, 0.1) : alpha(theme.palette.text.primary, 0.04),
        },
      }}
    >
      <Stack
        direction="row"
        spacing={1}
        sx={{
          alignItems: "flex-start",
          minWidth: 0,
          width: '100%'
        }}>
        <Icon
          fontSize="small"
          sx={{ color: selected ? 'primary.main' : 'text.secondary' }}
          aria-hidden
        />
        <Stack spacing={0.25} sx={{ minWidth: 0 }}>
          <Typography
            variant="body2"
            sx={{
              fontWeight: 700,
              letterSpacing: '-0.005em',
              color: selected ? 'primary.main' : 'text.primary',
              lineHeight: 1.2,
            }}
          >
            {heading}
          </Typography>
          <Typography
            variant="caption"
            sx={{
              color: "text.secondary",
              lineHeight: 1.4,
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
              maxHeight: 160,
              overflowY: 'auto'
            }}>
            {value}
          </Typography>
        </Stack>
      </Stack>
    </ButtonBase>
  );
}

export type SyncConflictReviewDialogProps = {
  open: boolean;
  questions: readonly ShownQuestion[];
  onApply: (answers: QuestionAnswer[]) => void;
  onDismiss: () => void;
};

/**
 * Asks which value to keep of each field that two devices changed. All other changes merge by themselves.
 *
 * A pick holds for the two values that it was made between. When one of them changes while the dialog is
 * open, that card asks again and the other picks stay.
 */
export function SyncConflictReviewDialog(props: SyncConflictReviewDialogProps): ReactElement {
  const { open, questions, onApply, onDismiss } = props;
  const [picks, setPicks] = useState<Record<string, Pick>>({});

  const rows = questions.map((shown) => {
    const between: Pick['between'] = [shown.here, shown.question.others[0]];
    const key = placeOf(shown.question);
    const pick = picks[key];
    const isMoved = pick !== undefined && !sameJson(pick.between, between);
    return { ...shown, key, between, isMoved, choice: isMoved ? undefined : pick?.keep };
  });

  const pickFor = (picked: typeof rows, keep: Choice) =>
    setPicks((prev) => ({ ...prev, ...Object.fromEntries(picked.map(({ key, between }) => [key, { keep, between }])) }));

  const answers = rows.flatMap(({ question, here, choice }) => (choice ? { question, here, keep: choice } : []));

  return (
    <Dialog
      open={open}
      onClose={onDismiss}
      aria-labelledby="encore-conflict-review-title"
      fullWidth
      maxWidth="sm"
      slotProps={{
        paper: {
          sx: {
            borderRadius: 3,
            overflow: 'hidden',
            border: `1px solid ${encoreHairline}`,
            boxShadow: encoreShadowLift,
          },
        },
      }}
    >
      <DialogTitle id="encore-conflict-review-title" sx={{ ...encoreDialogTitleSx, pb: 1.5 }}>
        <Stack direction="row" spacing={1} sx={{
          alignItems: "center"
        }}>
          <span>Review sync changes</span>
          <Tooltip
            arrow
            placement="bottom-start"
            title={
              <Typography variant="caption" component="div" sx={{ lineHeight: 1.55, maxWidth: 320 }}>
                Encore keeps your library in this browser and backs it up to Google Drive (
                <code>repertoire_data.json</code>). It merges what you change on different devices. It
                asks only when 2 devices changed the same field.
              </Typography>
            }
          >
            <IconButton size="small" aria-label="What is a sync conflict?" sx={{ color: 'text.secondary' }}>
              <HelpOutlineIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
      </DialogTitle>
      <DialogContent sx={{ ...encoreDialogContentSx, overflow: 'visible', pt: 1 }}>
        <Typography
          variant="body2"
          sx={{
            color: "text.secondary",
            lineHeight: 1.55,
            mb: 2
          }}>
          <strong>{rows.length === 1 ? '1 field' : `${rows.length} fields`}</strong> changed on this device and
          on another one. Pick which version to keep. Everything else syncs as usual.
        </Typography>

        {rows.length > 1 && (
          <Stack direction="row" spacing={1} sx={{ mb: 1.5, flexWrap: 'wrap' }} useFlexGap>
            <Button
              size="small"
              variant="outlined"
              startIcon={<LaptopMacIcon fontSize="small" />}
              onClick={() => pickFor(rows, 'here')}
              sx={{ textTransform: 'none', fontWeight: 600 }}
            >
              All this device
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={<CloudIcon fontSize="small" />}
              onClick={() => pickFor(rows, 'drive')}
              sx={{ textTransform: 'none', fontWeight: 600 }}
            >
              All Drive
            </Button>
          </Stack>
        )}

        <Stack
          spacing={1.25}
          sx={{
            maxHeight: { xs: '50vh', sm: '46vh' },
            overflowY: 'auto',
            pr: 0.5,
          }}
        >
          {rows.map((row) => (
            <Box
              key={row.key}
              sx={{
                borderRadius: 2,
                border: `1px solid ${encoreHairline}`,
                p: 1.25,
                bgcolor: 'background.paper',
              }}
            >
              <Stack
                direction="row"
                spacing={1}
                sx={{
                  alignItems: "center",
                  mb: 1,
                  minWidth: 0
                }}>
                <Typography
                  variant="caption"
                  sx={{
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: 'text.secondary',
                    flexShrink: 0,
                  }}
                >
                  {KIND_LABEL[row.question.kind]}
                </Typography>
                <Stack sx={{ minWidth: 0 }}>
                  <Typography
                    variant="body2"
                    sx={{ fontWeight: 700, lineHeight: 1.25 }}
                    noWrap
                  >
                    {row.title}
                  </Typography>
                  <Typography
                    variant="caption"
                    noWrap
                    sx={{
                      color: "text.secondary",
                      lineHeight: 1.3
                    }}>
                    {row.date ? `${formatShortDate(row.date)} · ${row.field}` : row.field}
                  </Typography>
                </Stack>
              </Stack>
              {row.isMoved && (
                <Typography variant="caption" role="status" sx={{ display: 'block', mb: 1, lineHeight: 1.4 }}>
                  This changed again. Look once more.
                </Typography>
              )}
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                <ChoiceCard
                  selected={row.choice === 'here'}
                  onClick={() => pickFor([row], 'here')}
                  side="here"
                  value={valueText(row.between[0], row.question.path.at(-1))}
                />
                <ChoiceCard
                  selected={row.choice === 'drive'}
                  onClick={() => pickFor([row], 'drive')}
                  side="drive"
                  value={valueText(row.between[1], row.question.path.at(-1))}
                />
              </Stack>
            </Box>
          ))}
        </Stack>
      </DialogContent>
      <DialogActions
        sx={{
          ...encoreDialogActionsSx,
          flexDirection: 'column',
          alignItems: 'stretch',
          gap: 1,
          pt: 2,
          borderTop: '1px solid',
          borderColor: encoreHairline,
        }}
      >
        <Stack direction="row" spacing={1} useFlexGap sx={{
          justifyContent: "flex-end"
        }}>
          <Button
            onClick={onDismiss}
            color="inherit"
            size="medium"
            sx={{ textTransform: 'none', fontWeight: 500 }}
          >
            Decide later
          </Button>
          <Button
            onClick={() => onApply(answers)}
            variant="contained"
            color="primary"
            size="medium"
            disabled={answers.length < rows.length}
            sx={{ textTransform: 'none', fontWeight: 700 }}
          >
            Apply
          </Button>
        </Stack>
      </DialogActions>
    </Dialog>
  );
}
