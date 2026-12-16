/**
 * Which formats a file can be downloaded as, and what to call the result.
 *
 * Pure and DOM-free: the menu (`useLabsDownloadFormatMenu`) and the converter
 * (`convertMediaToAudio`) both read this, so adding a format is one entry here plus one branch in
 * the converter. Any app's download button gets the same choices by passing a MIME type or file
 * name.
 */

/** `original` is the file's own bytes; every other id is a conversion target. */
export type LabsDownloadFormat = 'original' | LabsAudioConversionFormat;

export type LabsAudioConversionFormat = 'mp3' | 'wav';

export interface LabsDownloadFormatOption {
  id: LabsDownloadFormat;
  label: string;
  hint: string;
}

interface ConversionTarget {
  id: LabsAudioConversionFormat;
  extension: string;
  mimeType: string;
  label: string;
  hint: string;
  /** Source MIME types that already ARE this format, so offering it would only re-encode. */
  sameAs: readonly string[];
}

const CONVERSION_TARGETS: readonly ConversionTarget[] = [
  {
    id: 'mp3',
    extension: 'mp3',
    mimeType: 'audio/mpeg',
    label: 'MP3 audio',
    hint: 'Smaller file. Works almost anywhere',
    sameAs: ['audio/mpeg', 'audio/mp3'],
  },
  {
    id: 'wav',
    extension: 'wav',
    mimeType: 'audio/wav',
    label: 'WAV audio',
    hint: 'Lossless. Larger file',
    sameAs: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'],
  },
];

const EXTENSION_KIND: Record<string, 'audio' | 'video'> = {
  mp3: 'audio',
  m4a: 'audio',
  aac: 'audio',
  wav: 'audio',
  wave: 'audio',
  aif: 'audio',
  aiff: 'audio',
  caf: 'audio',
  flac: 'audio',
  ogg: 'audio',
  oga: 'audio',
  opus: 'audio',
  mp4: 'video',
  m4v: 'video',
  mov: 'video',
  webm: 'video',
  mkv: 'video',
};

const MIME_EXTENSION: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/flac': 'flac',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/aiff': 'aiff',
  'audio/x-aiff': 'aiff',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/x-m4v': 'm4v',
  'video/x-matroska': 'mkv',
};

export interface LabsDownloadSource {
  mimeType?: string | null;
  /** File name or label; its extension is the fallback when the MIME type is missing or generic. */
  fileName?: string | null;
  /**
   * The caller knows this is audio or video even when the type is missing (an Encore take with
   * no recorded MIME type). Unknown files otherwise get no menu.
   */
  knownMedia?: boolean;
}

function normalizedMime(mimeType: string | null | undefined): string {
  return (mimeType ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
}

/** Lower-case extension without the dot, or `undefined` when the name has none. */
export function fileExtension(fileName: string | null | undefined): string | undefined {
  const match = /\.([a-z0-9]{1,8})$/i.exec((fileName ?? '').trim());
  return match ? match[1]!.toLowerCase() : undefined;
}

/** `audio` / `video` when the source is media we can decode, `undefined` when it is not. */
export function mediaKindOf(source: LabsDownloadSource): 'audio' | 'video' | undefined {
  const mime = normalizedMime(source.mimeType);
  if (mime.startsWith('audio/') || mime === 'application/ogg') return 'audio';
  if (mime.startsWith('video/')) return 'video';
  const ext = fileExtension(source.fileName);
  return ext ? EXTENSION_KIND[ext] : undefined;
}

/** Extension of the original file, from its name first, then its MIME type. */
export function originalExtension(source: LabsDownloadSource): string | undefined {
  const ext = fileExtension(source.fileName);
  if (ext && EXTENSION_KIND[ext]) return ext;
  return MIME_EXTENSION[normalizedMime(source.mimeType)] ?? ext;
}

/**
 * The choices to show for a download. Returns `[]` when the file is not audio or video: the
 * caller then downloads the original in one click, with no menu.
 */
export function labsDownloadFormatOptions(source: LabsDownloadSource): LabsDownloadFormatOption[] {
  const kind = mediaKindOf(source) ?? (source.knownMedia ? 'media' : undefined);
  if (!kind) return [];
  const mime = normalizedMime(source.mimeType);
  const ext = originalExtension(source);
  const original: LabsDownloadFormatOption = {
    id: 'original',
    label: kind === 'video' ? 'Original video' : kind === 'audio' ? 'Original audio' : 'Original file',
    hint: ext ? `${ext.toUpperCase()} file, as uploaded` : 'As uploaded',
  };
  const conversions = CONVERSION_TARGETS.filter(
    (target) => !target.sameAs.includes(mime) && ext !== target.extension,
  ).map(({ id, label, hint }) => ({ id, label, hint }));
  return [original, ...conversions];
}

export function conversionTarget(format: LabsAudioConversionFormat): {
  extension: string;
  mimeType: string;
} {
  const target = CONVERSION_TARGETS.find((t) => t.id === format);
  if (!target) throw new Error(`Unknown conversion format: ${format}`);
  return { extension: target.extension, mimeType: target.mimeType };
}

/**
 * `Take 3.mov` + `mp3` → `Take 3.mp3`; a name without a media extension just gains one, so
 * `Demo v2.1` becomes `Demo v2.1.mp3`, not `Demo v2.mp3`.
 */
export function replaceFileExtension(fileName: string, extension: string): string {
  const trimmed = fileName.trim() || 'Download';
  const ext = fileExtension(trimmed);
  const stem = ext && EXTENSION_KIND[ext] ? trimmed.slice(0, trimmed.lastIndexOf('.')) : trimmed;
  return `${stem || 'Download'}.${extension}`;
}
