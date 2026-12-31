import { useState, useEffect, useCallback, useRef } from 'react';
import type { TimeSignature } from '../../shared/rhythm/types';
import type { SubdivisionLevel, SubdivisionVolumes } from '../engine/types';
import {
  saveProfile,
  listProfiles,
  deleteProfile,
  type SongProfile,
} from '../storage/pulseStorage';

const LAST_SESSION_KEY = 'pulse:last-session';

export interface LastSession {
  bpm: number;
  timeSignature: TimeSignature;
  volumes: SubdivisionVolumes;
  beatGrouping?: string;
  /** Missing on sessions saved before it was stored. */
  subdivisionLevel?: SubdivisionLevel;
}

export function loadLastSession(): LastSession | null {
  try {
    const raw = localStorage.getItem(LAST_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as LastSession;
  } catch {
    return null;
  }
}

export function saveLastSession(session: LastSession): void {
  try {
    localStorage.setItem(LAST_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Storage full or unavailable
  }
}

interface SongProfilesHook {
  profiles: SongProfile[];
  /** False when the browser refused to store the profile. */
  save: (name: string, data: Omit<SongProfile, 'id' | 'name' | 'createdAt' | 'updatedAt'>) => Promise<boolean>;
  remove: (id: number) => void;
}

export function useSongProfiles(): SongProfilesHook {
  const [profiles, setProfiles] = useState<SongProfile[]>([]);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const list = await listProfiles();
      if (mountedRef.current) {
        setProfiles(list);
      }
    } catch {
      // IndexedDB unavailable (private mode or broken backing store)
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const save = useCallback(
    async (
      name: string,
      data: Omit<SongProfile, 'id' | 'name' | 'createdAt' | 'updatedAt'>,
    ) => {
      try {
        await saveProfile(name, data);
      } catch {
        // IndexedDB unavailable (private mode or broken backing store)
        return false;
      }
      await refresh();
      return true;
    },
    [refresh],
  );

  const remove = useCallback(
    async (id: number) => {
      try {
        await deleteProfile(id);
        await refresh();
      } catch {
        // IndexedDB unavailable (private mode or broken backing store)
      }
    },
    [refresh],
  );

  return { profiles, save, remove };
}
