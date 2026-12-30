import JSZip from 'jszip';

export type MixamZipEntry = {
  /** Filename inside the archive (e.g. `front.png`). */
  fileName: string;
  blob: Blob;
};

/** Build a ZIP blob from Mixam-named page files. */
export async function buildMixamZipBlob(entries: readonly MixamZipEntry[]): Promise<Blob> {
  const zip = new JSZip();
  for (const entry of entries) {
    zip.file(entry.fileName, entry.blob);
  }
  return zip.generateAsync({ type: 'blob' });
}
