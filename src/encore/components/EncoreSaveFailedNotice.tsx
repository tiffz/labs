import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';
import type { ReactElement } from 'react';

/** Shown while an edit is not stored yet. It goes away by itself once a retry works. */
export function EncoreSaveFailedNotice({ open }: { open: boolean }): ReactElement {
  return (
    <Snackbar
      open={open}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      sx={{ bottom: { xs: 96, sm: 104 } }}
    >
      <Alert severity="error" variant="filled" sx={{ borderRadius: 2 }}>
        Couldn&apos;t save your changes. Keep this page open while Encore tries again.
      </Alert>
    </Snackbar>
  );
}
