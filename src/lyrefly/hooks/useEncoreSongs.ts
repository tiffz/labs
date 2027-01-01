import { useEffect, useState } from 'react';

import { readEncoreOriginals, type EncoreOriginalsRead } from '../../shared/federation/encoreOriginalsReader';
import {
  ENCORE_GOOGLE_IDENTITY_STORAGE_KEY,
  ENCORE_GOOGLE_SESSION_STORAGE_KEY,
  LABS_ENCORE_GOOGLE_IDENTITY_CHANGED_EVENT,
  readPersistedGoogleIdentity,
  readPersistedGoogleSession,
} from '../../shared/google/encoreGoogleTokenStorage';
import { ensureLyreflyGoogleDriveAccess } from '../drive/lyreflyGoogleDriveAccess';

const SIGNED_OUT_READ: EncoreOriginalsRead = {
  status: 'unavailable',
  reason: 'Sign in to see your Encore songs.',
};

function hasPersistedGoogleAuth(): boolean {
  return Boolean(readPersistedGoogleSession() || readPersistedGoogleIdentity());
}

/** Encore songs for the Shelf. Never triggers a BFF 401 or sign-in prompt when anonymous. */
export function useEncoreSongs(): EncoreOriginalsRead | null {
  const [hasAuth, setHasAuth] = useState<boolean>(hasPersistedGoogleAuth);
  const [read, setRead] = useState<EncoreOriginalsRead | null>(null);

  useEffect(() => {
    const sync = (): void => setHasAuth(hasPersistedGoogleAuth());
    const onStorage = (e: StorageEvent): void => {
      if (
        e.key === null ||
        e.key === ENCORE_GOOGLE_SESSION_STORAGE_KEY ||
        e.key === ENCORE_GOOGLE_IDENTITY_STORAGE_KEY
      ) {
        sync();
      }
    };
    window.addEventListener(LABS_ENCORE_GOOGLE_IDENTITY_CHANGED_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(LABS_ENCORE_GOOGLE_IDENTITY_CHANGED_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    if (!hasAuth) return;
    let cancelled = false;
    void (async () => {
      let token: string;
      try {
        token = await ensureLyreflyGoogleDriveAccess({ interactive: false });
      } catch {
        if (!cancelled) setRead(SIGNED_OUT_READ);
        return;
      }
      const next = await readEncoreOriginals(token);
      if (!cancelled) setRead(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [hasAuth]);

  return hasAuth ? read : SIGNED_OUT_READ;
}
