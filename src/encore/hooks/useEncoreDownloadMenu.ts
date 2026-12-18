import type { EncoreDownloadProps } from '../drive/encoreResourceDownload';
import {
  useLabsDownloadFormatMenu,
  type LabsDownloadFormatMenu,
} from '../../shared/media/convert/useLabsDownloadFormatMenu';

const NO_DOWNLOAD = async () => {};

/**
 * Wire one Encore download button to the shared format menu. Spread `triggerProps` on the button,
 * render `menu` beside it. Safe to call with `undefined` when the surface has nothing to download.
 */
export function useEncoreDownloadMenu(download: EncoreDownloadProps | null | undefined): LabsDownloadFormatMenu {
  return useLabsDownloadFormatMenu({
    onDownload: download?.onDownload ?? NO_DOWNLOAD,
    disabled: !download || download.disabled,
    mimeType: download?.mimeType,
    fileName: download?.fileName,
    knownMedia: download?.knownMedia,
  });
}
