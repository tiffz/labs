import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./driveFetch', () => ({
  driveGetFileMetadata: vi.fn(),
}));

import { driveGetFileMetadata } from './driveFetch';
import { verifyUploadedSidecarSize } from './verifyUploadedSidecarSize';

const driveGetFileMetadataMock = driveGetFileMetadata as ReturnType<typeof vi.fn>;

describe('verifyUploadedSidecarSize', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('passes when Drive reports the exact uploaded byte count', async () => {
    driveGetFileMetadataMock.mockResolvedValueOnce({ id: 'file-1', size: '42' });
    await expect(verifyUploadedSidecarSize('tok', 'file-1', 42, 'PDF')).resolves.toBeUndefined();
    expect(driveGetFileMetadataMock).toHaveBeenCalledWith('tok', 'file-1', 'id,size');
  });

  it('throws when Drive reports fewer or missing bytes', async () => {
    driveGetFileMetadataMock.mockResolvedValueOnce({ id: 'file-1', size: '12' });
    await expect(verifyUploadedSidecarSize('tok', 'file-1', 42, 'PDF')).rejects.toThrow(
      /Upload verification failed for PDF: Drive has 12 bytes, expected 42/,
    );

    driveGetFileMetadataMock.mockResolvedValueOnce({ id: 'file-1' });
    await expect(verifyUploadedSidecarSize('tok', 'file-1', 42, 'PDF')).rejects.toThrow(
      /Upload verification failed for PDF: Drive has -1 bytes, expected 42/,
    );
  });
});

/**
 * Guard-parity contract (PROCESS_BACKLOG § Drive-sync red-team #14/#26):
 * Every portfolio sidecar sync module that uploads blobs via `driveUploadFileResumable` verifies
 * the uploaded byte size before recording `driveFileId` or writing the referencing JSON.
 *
 * The set is DERIVED from `src/<app>/drive/*Sync.ts` files calling `driveUploadFileResumable`.
 */
describe('every portfolio sidecar uploader verifies uploaded byte size', () => {
  const SRC = path.join(process.cwd(), 'src');

  function walk(dir: string, out: string[] = []): string[] {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, out);
      else if (entry.name.endsWith('.ts') && !entry.name.includes('.test.')) out.push(full);
    }
    return out;
  }

  const sidecarUploaders = walk(SRC).filter((file) => {
    const rel = path.relative(SRC, file);
    if (rel.startsWith(`shared${path.sep}`)) return false;
    if (!/drive\/.*Sync\.ts$/.test(rel.replace(/\\/g, '/'))) return false;
    const source = fs.readFileSync(file, 'utf8');
    return /\bdriveUploadFileResumable\s*\(/.test(source);
  });

  it('discovers all portfolio sidecar upload modules', () => {
    expect(sidecarUploaders.length).toBeGreaterThanOrEqual(5);
  });

  it.each(sidecarUploaders.map((f) => [path.relative(SRC, f), f]))(
    '%s calls verifyUploadedSidecarSize after driveUploadFileResumable',
    (_rel, file) => {
      const source = fs.readFileSync(file as string, 'utf8');
      expect(source).toContain('verifyUploadedSidecarSize');
    },
  );
});
