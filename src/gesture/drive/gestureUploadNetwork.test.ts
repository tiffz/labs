// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { DriveHttpError } from '../../shared/drive/driveFetch';
import {
  driveUploadFileWithNetworkRetry,
  isBrowserOffline,
  isTransientUploadError,
  waitForNetworkOnline,
} from './gestureUploadNetwork';

describe('gestureUploadNetwork', () => {
  describe('isTransientUploadError', () => {
    it('treats Drive 5xx and rate limits as transient', () => {
      expect(isTransientUploadError(new DriveHttpError('slow', 503))).toBe(true);
      expect(isTransientUploadError(new DriveHttpError('rate', 429))).toBe(true);
    });

    it('treats fetch failures as transient', () => {
      expect(isTransientUploadError(new TypeError('Failed to fetch'))).toBe(true);
    });

    it('does not treat auth errors as transient', () => {
      expect(isTransientUploadError(new DriveHttpError('denied', 403))).toBe(false);
    });
  });

  describe('driveUploadFileWithNetworkRetry', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it('retries after a transient failure when online', async () => {
      const upload = vi
        .fn()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce({ id: 'file-1' });

      const result = await driveUploadFileWithNetworkRetry(upload);
      expect(result.id).toBe('file-1');
      expect(upload).toHaveBeenCalledTimes(2);
    });

    it('stops on DriveHttpError (429/503) instead of restarting throttled uploads forever', async () => {
      vi.useFakeTimers();
      vi.stubGlobal('navigator', { onLine: true });
      const err = new DriveHttpError('rate limited', 429);
      const onWaiting = vi.fn();
      const upload = vi.fn().mockImplementation(async () => {
        if (upload.mock.calls.length > 10) {
          throw new Error('infinite restart loop');
        }
        throw err;
      });

      const promise = driveUploadFileWithNetworkRetry(upload, { onWaiting });
      const settled = expect(promise).rejects.toBe(err);
      await vi.runAllTimersAsync();
      await settled;
      expect(upload).toHaveBeenCalledTimes(1);
      expect(onWaiting).not.toHaveBeenCalled();
    });

    it('stops after bounded quick retries when a fetch failure persists while online', async () => {
      vi.useFakeTimers();
      vi.stubGlobal('navigator', { onLine: true });
      const err = new TypeError('Failed to fetch');
      const onWaiting = vi.fn();
      const upload = vi.fn().mockImplementation(async () => {
        if (upload.mock.calls.length > 10) {
          throw new Error('infinite online retry loop');
        }
        throw err;
      });

      const promise = driveUploadFileWithNetworkRetry(upload, { onWaiting });
      const settled = expect(promise).rejects.toBe(err);
      await vi.runAllTimersAsync();
      await settled;
      expect(upload).toHaveBeenCalledTimes(4);
      expect(onWaiting).not.toHaveBeenCalled();
    });

    it('waits for online recovery and retries when the browser is offline', async () => {
      vi.stubGlobal('navigator', { onLine: false });
      const onWaiting = vi.fn(() => {
        vi.stubGlobal('navigator', { onLine: true });
        queueMicrotask(() => window.dispatchEvent(new Event('online')));
      });
      const upload = vi
        .fn()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce({ id: 'file-after-offline' });

      const result = await driveUploadFileWithNetworkRetry(upload, { onWaiting });
      expect(result.id).toBe('file-after-offline');
      expect(upload).toHaveBeenCalledTimes(2);
      expect(onWaiting).toHaveBeenCalledTimes(1);
    });
  });

  describe('waitForNetworkOnline', () => {
    beforeEach(() => {
      vi.stubGlobal('navigator', { onLine: false });
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('resolves true when the browser comes back online', async () => {
      const promise = waitForNetworkOnline({ maxWaitMs: 5000 });
      vi.stubGlobal('navigator', { onLine: true });
      window.dispatchEvent(new Event('online'));
      await expect(promise).resolves.toBe(true);
    });

    it('returns false when still offline after the deadline', async () => {
      await expect(waitForNetworkOnline({ maxWaitMs: 50 })).resolves.toBe(false);
    });
  });

  describe('isBrowserOffline', () => {
    it('reflects navigator.onLine', () => {
      vi.stubGlobal('navigator', { onLine: false });
      expect(isBrowserOffline()).toBe(true);
      vi.unstubAllGlobals();
    });
  });
});
