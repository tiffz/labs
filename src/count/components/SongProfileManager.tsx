import { useRef, useState } from 'react';
import type { TimeSignature } from '../../shared/rhythm/types';
import type { SubdivisionLevel, SubdivisionVolumes } from '../engine/types';
import type { SongProfile } from '../storage/pulseStorage';

interface SongProfileManagerProps {
  currentBpm: number;
  currentTimeSignature: TimeSignature;
  currentVolumes: SubdivisionVolumes;
  currentBeatGrouping?: string;
  currentSubdivisionLevel: SubdivisionLevel;
  profiles: SongProfile[];
  onSave: (name: string, profile: Omit<SongProfile, 'id' | 'name' | 'createdAt' | 'updatedAt'>) => Promise<boolean>;
  onLoad: (profile: SongProfile) => void;
  onDelete: (id: number) => void;
}

export function SongProfileManager({
  currentBpm,
  currentTimeSignature,
  currentVolumes,
  currentBeatGrouping,
  currentSubdivisionLevel,
  profiles,
  onSave,
  onLoad,
  onDelete,
}: SongProfileManagerProps) {
  const [name, setName] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const savingRef = useRef(false);

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed || savingRef.current) return;
    savingRef.current = true;
    const saved = await onSave(trimmed, {
      bpm: currentBpm,
      timeSignature: currentTimeSignature,
      volumes: currentVolumes,
      beatGrouping: currentBeatGrouping,
      subdivisionLevel: currentSubdivisionLevel,
    });
    savingRef.current = false;
    setSaveFailed(!saved);
    // Keep the name after a failed save, and any new name typed while this one was saving.
    if (saved) setName((current) => (current === name ? '' : current));
  };

  return (
    <div>
      <div className="pulse-save-row">
        <input
          className="pulse-save-input"
          type="text"
          placeholder="Profile name…"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void handleSave()}
          aria-label="Profile name"
        />
        {/* `aria-disabled`, not `disabled`: saving empties the name, and would drop the focus. */}
        <button
          className="pulse-save-btn"
          onClick={() => void handleSave()}
          type="button"
          aria-disabled={!name.trim()}
        >
          SAVE
        </button>
      </div>
      {saveFailed && (
        <p className="pulse-save-error" role="alert">
          Couldn&apos;t save this profile. Try again, or open Count in a normal window.
        </p>
      )}

      <div className="pulse-profile-list">
        {profiles.length === 0 && (
          <div className="pulse-profile-meta" style={{ textAlign: 'center', padding: 12 }}>
            No saved profiles
          </div>
        )}
        {profiles.map((p) => (
          <div className="pulse-profile-item" key={p.id}>
            <div>
              <div className="pulse-profile-name">{p.name}</div>
              <div className="pulse-profile-meta">
                {p.bpm} BPM · {p.timeSignature.numerator}/{p.timeSignature.denominator}
                {p.beatGrouping ? ` (${p.beatGrouping})` : ''}
              </div>
            </div>
            <div className="pulse-profile-actions">
              <button
                className="pulse-profile-btn"
                onClick={() => onLoad(p)}
                type="button"
              >
                LOAD
              </button>
              <button
                className="pulse-profile-btn is-danger"
                onClick={() => onDelete(p.id!)}
                type="button"
              >
                DEL
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
