import {
  driveGetMediaArrayBuffer,
  driveResolveFileForMedia,
  DriveHttpError,
} from './driveFetch';
import { triggerBlobDownload } from '../../shared/utils/triggerBlobDownload';
import type { EncoreMiscResource } from '../types';
import type { OriginalAudioTake } from '../originals/types';
import {
  replaceFileExtension,
  conversionTarget,
  type LabsDownloadFormat,
} from '../../shared/media/convert/mediaDownloadFormats';

export type EncoreResourceDownloadTarget = {
  filename: string;
  driveFileId?: string;
  url?: string;
  mimeType?: string;
};

export function isEncoreResourceDownloadable(resource: {
  driveFileId?: string;
  url?: string;
}): boolean {
  if (resource.driveFileId?.trim()) return true;
  const url = resource.url?.trim() ?? '';
  return url.startsWith('blob:') || /^https?:\/\//i.test(url);
}

export function encoreResourceDownloadDisabled(
  resource: { driveFileId?: string; url?: string },
  accessToken: string | null,
): { disabled: boolean; reason?: string } {
  if (resource.driveFileId?.trim() && !accessToken) {
    return { disabled: true, reason: 'Sign in to Google to download' };
  }
  return { disabled: false };
}

export function encoreResourceDownloadTargetFromMisc(
  resource: EncoreMiscResource,
): EncoreResourceDownloadTarget | null {
  if (!isEncoreResourceDownloadable(resource)) return null;
  return {
    filename: resource.label.trim() || 'file',
    driveFileId: resource.driveFileId,
    url: resource.url,
    mimeType: resource.mimeType,
  };
}

export function encoreResourceDownloadTargetFromTake(
  take: OriginalAudioTake,
): EncoreResourceDownloadTarget | null {
  if (!take.driveFileId?.trim()) return null;
  return {
    filename: take.label.trim() || 'take',
    driveFileId: take.driveFileId,
    mimeType: take.mimeType,
  };
}

export function encoreResourceDownloadTargetFromDriveFile(
  filename: string,
  driveFileId: string,
  mimeType?: string,
): EncoreResourceDownloadTarget {
  return {
    filename: filename.trim() || 'file',
    driveFileId,
    mimeType,
  };
}

function extensionFromMime(mime: string): string {
  const normalized = mime.toLowerCase().split(';')[0]?.trim() ?? '';
  const map: Record<string, string> = {
    'application/pdf': '.pdf',
    'audio/mpeg': '.mp3',
    'audio/mp4': '.m4a',
    'audio/wav': '.wav',
    'audio/webm': '.webm',
    'audio/aac': '.aac',
    'audio/flac': '.flac',
    'audio/ogg': '.ogg',
    'text/plain': '.txt',
  };
  if (map[normalized]) return map[normalized]!;
  if (normalized.startsWith('audio/')) return `.${normalized.slice('audio/'.length)}`;
  if (normalized.startsWith('video/')) return `.${normalized.slice('video/'.length)}`;
  return '';
}

function ensureDownloadFilename(preferred: string, driveName?: string, mime?: string): string {
  const base = preferred.trim() || driveName?.trim() || 'download';
  if (/\.[a-z0-9]{1,8}$/i.test(base)) return base;
  if (driveName?.includes('.')) {
    return `${base}${driveName.slice(driveName.lastIndexOf('.'))}`;
  }
  const ext = mime ? extensionFromMime(mime) : '';
  return ext ? `${base}${ext}` : base;
}

async function downloadHttpUrl(url: string, filename: string): Promise<void> {
  try {
    const res = await fetch(url);
    if (res.ok) {
      triggerBlobDownload(await res.blob(), filename);
      return;
    }
  } catch {
    /* fall through to anchor navigation */
  }
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

async function fetchHttpBlob(url: string): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch (cause) {
    throw new Error("We couldn't fetch this link to convert it. Download the original instead.", { cause });
  }
  if (!res.ok) throw new Error(`We couldn't fetch this link (${res.status}).`);
  return res.blob();
}

/** Save `bytes` as-is, or convert them first. The converter loads only when someone converts. */
async function saveAs(
  bytes: Blob,
  filename: string,
  format: LabsDownloadFormat,
): Promise<void> {
  if (format === 'original') {
    triggerBlobDownload(bytes, filename);
    return;
  }
  const { convertMediaToAudio } = await import('../../shared/media/convert/convertMediaToAudio');
  const converted = await convertMediaToAudio(bytes, format);
  triggerBlobDownload(converted, replaceFileExtension(filename, conversionTarget(format).extension));
}

/**
 * Download an Encore file, as uploaded (`original`) or converted to MP3 / WAV. Conversion runs
 * in the browser: see `src/shared/media/convert/`.
 */
export async function triggerEncoreResourceDownload(
  target: EncoreResourceDownloadTarget,
  accessToken: string | null,
  format: LabsDownloadFormat = 'original',
): Promise<void> {
  const driveId = target.driveFileId?.trim();
  const url = target.url?.trim();

  if (driveId && accessToken) {
    const { mediaFileId, meta } = await driveResolveFileForMedia(accessToken, driveId);
    const buffer = await driveGetMediaArrayBuffer(accessToken, mediaFileId);
    const mime = target.mimeType ?? meta.mimeType ?? 'application/octet-stream';
    const filename = ensureDownloadFilename(target.filename, meta.name, mime);
    await saveAs(new Blob([buffer], { type: mime }), filename, format);
    return;
  }

  if (url) {
    const filename = ensureDownloadFilename(target.filename, undefined, target.mimeType);
    if (format === 'original') {
      await downloadHttpUrl(url, filename);
      return;
    }
    await saveAs(await fetchHttpBlob(url), filename, format);
    return;
  }

  if (driveId) {
    throw new DriveHttpError('Sign in to Google to download this file.', 403);
  }

  throw new Error('No downloadable file attached.');
}

/**
 * Everything a download button needs: the click handler, the gate, and what the file is, so the
 * format menu (`useLabsDownloadFormatMenu`) can offer MP3 / WAV for audio and video.
 */
export type EncoreDownloadProps = {
  onDownload: (format: LabsDownloadFormat) => Promise<void>;
  disabled: boolean;
  disabledReason?: string;
  mimeType?: string;
  fileName: string;
  /** Takes are always audio or video, even when no MIME type was recorded. */
  knownMedia?: boolean;
};

export function encoreDownloadProps(
  target: EncoreResourceDownloadTarget,
  accessToken: string | null,
  options?: { knownMedia?: boolean },
): EncoreDownloadProps {
  const gate = encoreResourceDownloadDisabled(target, accessToken);
  return {
    onDownload: (format) => triggerEncoreResourceDownload(target, accessToken, format),
    disabled: gate.disabled,
    disabledReason: gate.reason,
    mimeType: target.mimeType,
    fileName: target.filename,
    knownMedia: options?.knownMedia,
  };
}

/** Download props for a take, or `null` when it has no Drive copy to download. */
export function encoreTakeDownloadProps(
  take: OriginalAudioTake,
  accessToken: string | null,
): EncoreDownloadProps | null {
  const target = encoreResourceDownloadTargetFromTake(take);
  return target ? encoreDownloadProps(target, accessToken, { knownMedia: true }) : null;
}

/** Tooltip for a download button: the gate's reason, the action, or why there is nothing yet. */
export function encoreDownloadTooltip(download: EncoreDownloadProps | null | undefined, action: string): string {
  if (!download) return 'Download works once this take is backed up to Drive';
  return (download.disabled ? download.disabledReason : undefined) ?? action;
}
