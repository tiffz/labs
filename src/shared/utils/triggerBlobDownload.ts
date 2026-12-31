/** Long enough for a big file, or for iOS Safari to ask before it saves. */
const REVOKE_AFTER_MS = 40_000;

/** Trigger a browser download for an in-memory blob (revokes the object URL after a delay). */
export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}
