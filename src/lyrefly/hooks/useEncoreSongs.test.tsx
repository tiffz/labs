// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearPersistedGoogleIdentity,
  clearPersistedGoogleSession,
  LABS_ENCORE_GOOGLE_IDENTITY_CHANGED_EVENT,
  writePersistedGoogleIdentity,
  writePersistedGoogleSession,
} from '../../shared/google/encoreGoogleTokenStorage';

const ensureAccessMock = vi.fn<() => Promise<string>>();
const readOriginalsMock = vi.fn();

vi.mock('../drive/lyreflyGoogleDriveAccess', () => ({
  ensureLyreflyGoogleDriveAccess: () => ensureAccessMock(),
}));

vi.mock('../../shared/federation/encoreOriginalsReader', () => ({
  readEncoreOriginals: (token: string) => readOriginalsMock(token),
}));

import { useEncoreSongs } from './useEncoreSongs';

describe('useEncoreSongs', () => {
  beforeEach(() => {
    clearPersistedGoogleSession();
    clearPersistedGoogleIdentity();
    ensureAccessMock.mockReset();
    readOriginalsMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    clearPersistedGoogleSession();
    clearPersistedGoogleIdentity();
  });

  it('does not hit Google session refresh when no persisted session or identity exists', async () => {
    ensureAccessMock.mockRejectedValue(new Error('401 unauthorized'));
    const { result } = renderHook(() => useEncoreSongs());

    await waitFor(() => {
      expect(result.current).toEqual({
        status: 'unavailable',
        reason: 'Sign in to see your Encore songs.',
      });
    });

    expect(ensureAccessMock).not.toHaveBeenCalled();
    expect(readOriginalsMock).not.toHaveBeenCalled();
  });

  it('loads Encore songs once a persisted Google session or identity arrives', async () => {
    let resolveToken!: (tok: string) => void;
    ensureAccessMock.mockImplementation(
      () => new Promise<string>((resolve) => { resolveToken = resolve; }),
    );
    readOriginalsMock.mockResolvedValue({ status: 'ok', songs: [] });

    const { result } = renderHook(() => useEncoreSongs());
    await waitFor(() => {
      expect(result.current?.status).toBe('unavailable');
    });
    expect(ensureAccessMock).not.toHaveBeenCalled();

    act(() => {
      writePersistedGoogleSession('tok-123', 3600);
      writePersistedGoogleIdentity({ email: 'artist@example.com', displayName: 'Artist' });
      window.dispatchEvent(new Event(LABS_ENCORE_GOOGLE_IDENTITY_CHANGED_EVENT));
    });
    await act(async () => {
      resolveToken('tok-123');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current).toEqual({ status: 'ok', songs: [] });
    expect(ensureAccessMock).toHaveBeenCalledTimes(1);
    expect(readOriginalsMock).toHaveBeenCalledWith('tok-123');
  });
});
