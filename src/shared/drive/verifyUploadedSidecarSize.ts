import { driveGetFileMetadata } from './driveFetch';

/**
 * Verify an uploaded Drive sidecar file has the byte size we sent (red-team #14/#26).
 * Throws before the caller persists `driveFileId` or writes the referencing envelope/package JSON.
 */
export async function verifyUploadedSidecarSize(
  accessToken: string,
  fileId: string,
  expectedBytes: number,
  label: string,
): Promise<void> {
  const meta = await driveGetFileMetadata(accessToken, fileId, 'id,size');
  const actual = Number(meta.size ?? -1);
  if (actual !== expectedBytes) {
    throw new Error(
      `Upload verification failed for ${label}: Drive has ${actual} bytes, expected ${expectedBytes}. It was not marked synced — it will retry.`,
    );
  }
}
