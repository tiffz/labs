import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Typography from '@mui/material/Typography';
import CloudUploadOutlinedIcon from '@mui/icons-material/CloudUploadOutlined';
import { useCallback, useState } from 'react';

import { useIsTouchPointer } from '../../shared/layout/useViewportMatch';
import DriveFolderImportDialog from './DriveFolderImportDialog';
import ZineboxLibraryAddPanel from './ZineboxLibraryAddPanel';

type DriveReviewSession = {
  folderInput: string;
  accessToken: string;
};

type ZineboxUploadMenuProps = {
  disabled?: boolean;
  tagSuggestions: readonly string[];
  onLocalFiles: (files: File[]) => void;
  /** Dropped PDFs import at once, skipping the review (ADR 0030). Defaults to `onLocalFiles`. */
  onDroppedFiles?: (files: File[]) => void;
  onDriveImportComplete?: (summary: string) => void;
  onError: (message: string | null) => void;
};

export default function ZineboxUploadMenu({
  disabled = false,
  tagSuggestions,
  onLocalFiles,
  onDroppedFiles,
  onDriveImportComplete,
  onError,
}: ZineboxUploadMenuProps): React.ReactElement {
  const touch = useIsTouchPointer();
  const [open, setOpen] = useState(false);
  const [driveReview, setDriveReview] = useState<DriveReviewSession | null>(null);

  const handleClose = useCallback(() => setOpen(false), []);

  const handleLocalFiles = useCallback(
    (files: File[]) => {
      onLocalFiles(files);
      setOpen(false);
    },
    [onLocalFiles],
  );
  const handleDroppedFiles = useCallback(
    (files: File[]) => {
      (onDroppedFiles ?? onLocalFiles)(files);
      setOpen(false);
    },
    [onDroppedFiles, onLocalFiles],
  );

  const handleDriveImportComplete = useCallback(
    (summary: string) => {
      onDriveImportComplete?.(summary);
      setOpen(false);
      setDriveReview(null);
    },
    [onDriveImportComplete],
  );

  const handleOpenDriveReview = useCallback(
    (session: DriveReviewSession) => {
      setDriveReview(session);
      setOpen(false);
    },
    [],
  );

  const handleDriveReviewClose = useCallback(() => {
    setDriveReview(null);
  }, []);

  return (
    <>
      <Button
        size="small"
        variant="contained"
        startIcon={<CloudUploadOutlinedIcon />}
        disabled={disabled}
        onClick={() => setOpen(true)}
        sx={{ textTransform: 'none', flexShrink: 0 }}
      >
        Upload zines
      </Button>
      <Dialog
        open={open}
        onClose={handleClose}
        fullWidth
        maxWidth="sm"
        aria-labelledby="zinebox-upload-dialog-title"
      >
        <DialogTitle id="zinebox-upload-dialog-title">Upload zines</DialogTitle>
        <DialogContent>
          <Typography
            variant="body2"
            sx={{
              color: "text.secondary",
              mb: 2,
              lineHeight: 1.45
            }}>
            Add PDFs from your device or import a Google Drive folder.
            {touch ? null : ' You can also drop PDFs anywhere on the library page.'}
          </Typography>
          <ZineboxLibraryAddPanel
            disabled={disabled}
            onLocalFiles={handleLocalFiles}
            onDroppedFiles={handleDroppedFiles}
            onOpenDriveReview={handleOpenDriveReview}
            onError={onError}
          />
        </DialogContent>
      </Dialog>
      <DriveFolderImportDialog
        open={driveReview != null}
        folderInput={driveReview?.folderInput ?? ''}
        accessToken={driveReview?.accessToken ?? null}
        tagSuggestions={tagSuggestions}
        onClose={handleDriveReviewClose}
        onComplete={handleDriveImportComplete}
        onError={onError}
      />
    </>
  );
}
