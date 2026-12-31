/**
 * Safari refuses to store any file in a private window, even a 2-byte one, and says only "Error
 * preparing Blob/File data to be stored in object store". Measured in WebKit on 2026-12-27; Firefox
 * saves the same file. The copy says "can happen" because WebKit gives no reason we can read.
 */
const WEBKIT_CANNOT_STORE_FILE = /preparing Blob\/File data/i;

/**
 * What to tell someone when a save fails. When opening or adding a file, other errors show as they
 * are. Pass `otherwise` for an edit, where the browser's own words would mean nothing.
 */
export function describeStanzaSaveError(error: unknown, otherwise?: string): string {
  const message = error instanceof Error ? error.message : String(error);
  if (WEBKIT_CANNOT_STORE_FILE.test(message)) {
    return "Your browser couldn't save this file. This can happen in a private window. Open Stanza in a normal window, then try again.";
  }
  return otherwise ?? message;
}
