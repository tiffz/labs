import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Typography from '@mui/material/Typography';
import type { ReactElement } from 'react';
import type { EncoreSyncContextValue } from '../context/encoreSyncContextStore';

export type SyncAskDialogProps = {
  open: boolean;
  ask: EncoreSyncContextValue['ask'];
  /** The address of the signed-in account. */
  account: string | null;
  onAgree: () => void;
  onDismiss: () => void;
};

/** Asks before a sync does what nobody could take back. So far nothing has changed, here or on Drive. */
export function SyncAskDialog({ open, ask, account, onAgree, onDismiss }: SyncAskDialogProps): ReactElement {
  const words =
    ask === 'another account'
      ? {
          title: 'Add songs to this account?',
          body: `The songs on this device are not in the Google Drive of ${account ?? 'this account'}. Encore can add them there. Your other account keeps its own copy.`,
          later: 'Not now',
          agree: 'Add songs',
        }
      : {
          title: 'Drive sync conflict',
          body: 'Encore cannot read your library on Google Drive. You can replace it with the library on this device. To keep what only Drive has, restore an older version of the file there first.',
          later: 'Later',
          agree: 'Keep this device',
        };
  return (
    <Dialog open={open} onClose={onDismiss} aria-labelledby="encore-sync-ask-title">
      <DialogTitle id="encore-sync-ask-title">{words.title}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ lineHeight: 1.5 }}>
          {words.body}
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onDismiss}>{words.later}</Button>
        <Button variant="contained" onClick={onAgree}>
          {words.agree}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
