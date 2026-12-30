import React, { useRef } from 'react';
import type { TimeSignature } from '../types';
import type { PlaybackSettings } from '../types/settings';
import BeatGroupingField from './BeatGroupingField';
import SettingsMenu from './SettingsMenu';
import { MetronomeSplitControl, useMetronomePreferences, type MetronomePreferences } from '../../shared/audio/platform/metronome';
import BpmInput from '../../shared/components/music/BpmInput';
import MusicValueStrip, { MusicValueCell, TempoCell } from '../../shared/components/music/MusicValueStrip';
import TimeSignatureInput from '../../shared/components/music/TimeSignatureInput';
import { useIsNarrowViewport } from '../../shared/layout/useViewportMatch';
import { DRUMS_SHEET_MAX_WIDTH_PX } from '../utils/drumsLayout';
import {
  isAsymmetricTimeSignature,
  isCompoundTimeSignature,
  getDefaultBeatGrouping,
  formatBeatGrouping,
} from '../utils/timeSignatureUtils';

interface PlaybackControlsProps {
  bpm: number;
  onBpmChange: (bpm: number) => void;
  timeSignature: TimeSignature;
  onTimeSignatureChange: (timeSignature: TimeSignature) => void;
  isPlaying: boolean;
  onPlay: () => void;
  onStop: () => void;
  metronomeEnabled: boolean;
  onMetronomeToggle: (enabled: boolean) => void;
  onSettingsClick: () => void;
  showSettings?: boolean;
  playbackSettings?: PlaybackSettings;
  onSettingsChange?: (settings: PlaybackSettings) => void;
  onSettingsClose?: () => void;
  metronomePreferences?: MetronomePreferences;
  onMetronomePreferencesChange?: (prefs: MetronomePreferences) => void;
}

const PlaybackControls: React.FC<PlaybackControlsProps> = ({
  bpm,
  onBpmChange,
  timeSignature,
  onTimeSignatureChange,
  isPlaying,
  onPlay,
  onStop,
  metronomeEnabled,
  onMetronomeToggle,
  onSettingsClick,
  showSettings = false,
  playbackSettings,
  onSettingsChange,
  onSettingsClose,
  metronomePreferences: metronomePreferencesProp,
  onMetronomePreferencesChange,
}) => {
  const internalMetronomePrefs = useMetronomePreferences({
    storageKey: metronomePreferencesProp ? undefined : 'drums-metronome-prefs',
    timeSignature: { numerator: timeSignature.numerator, denominator: timeSignature.denominator },
  });
  const preferences = metronomePreferencesProp ?? internalMetronomePrefs.preferences;
  const setPreferences = onMetronomePreferencesChange ?? internalMetronomePrefs.setPreferences;
  const settingsButtonRef = useRef<HTMLButtonElement>(null);

  const isTouchLayout = useIsNarrowViewport(DRUMS_SHEET_MAX_WIDTH_PX);
  const showsGrouping =
    isCompoundTimeSignature(timeSignature) ||
    isAsymmetricTimeSignature(timeSignature) ||
    timeSignature.denominator === 16;
  const meter = `${timeSignature.numerator}/${timeSignature.denominator}`;
  const beatGroups = getDefaultBeatGrouping(timeSignature);
  const grouping = formatBeatGrouping(beatGroups);
  // 1+1+1+1 says nothing the meter does not, and 16 of them do not fit.
  const isGrouped = showsGrouping && beatGroups.some((beats) => beats > 1);
  const handleBpmChange = (next: number) =>
    onBpmChange(Math.max(20, Math.min(300, Math.round(next))));

  return (
    <div className="playback-controls-bar">
      {/* Playback Controls - moved to front */}
      <div className="playback-buttons">
        {!isPlaying ? (
          <button
            className="play-button"
            onClick={onPlay}
            type="button"
            aria-label="Play rhythm (Spacebar)"
            title="Play (Spacebar)"
          >
            <span className="material-symbols-outlined">play_arrow</span>
            <span className="play-button__label">Play</span>
          </button>
        ) : (
          <button
            className="stop-button"
            onClick={onStop}
            type="button"
            aria-label="Stop playback (Spacebar)"
            title="Stop (Spacebar)"
          >
            <span className="material-symbols-outlined">stop</span>
            <span className="stop-button__label">Stop</span>
          </button>
        )}
      </div>

      {/* Timing Controls */}
      <div className="timing-controls">
        {isTouchLayout ? (
          <MusicValueStrip label="Rhythm settings">
            <TempoCell
              bpm={bpm}
              onChange={handleBpmChange}
              min={20}
              max={300}
              dropdownClassName="drums-bpm-dropdown"
              sliderClassName="drums-bpm-slider"
            />
            <MusicValueCell
              name="Meter"
              spoken={isGrouped ? `${meter}, grouped ${grouping}` : meter}
              disabled={isPlaying}
              value={
                <>
                  {meter}
                  {isGrouped ? (
                    <span className="music-value-cell__unit">{grouping}</span>
                  ) : null}
                </>
              }
            >
              <TimeSignatureInput
                layout="block"
                value={timeSignature}
                onChange={onTimeSignatureChange}
                dropdownClassName="drums-time-sig-dropdown"
                showGrouping={showsGrouping}
              />
            </MusicValueCell>
          </MusicValueStrip>
        ) : (
          <div className="timing-inputs shared-music-timing-row">
            <TimeSignatureInput
              value={timeSignature}
              onChange={onTimeSignatureChange}
              disabled={isPlaying}
              className="drums-shared-time-sig-input"
              dropdownClassName="drums-floating-menu drums-time-sig-dropdown"
            />
            <div className="bpm-control-inline">
              <BpmInput
                value={bpm}
                onChange={handleBpmChange}
                min={20}
                max={300}
                className="drums-shared-bpm-input"
                dropdownClassName="drums-floating-menu drums-bpm-dropdown"
                sliderClassName="drums-bpm-slider"
                leadingActions={<span className="drums-bpm-inline-label">BPM</span>}
              />
            </div>

            {showsGrouping ? (
              <BeatGroupingField
                timeSignature={timeSignature}
                onTimeSignatureChange={onTimeSignatureChange}
                disabled={isPlaying}
              />
            ) : null}

          </div>
        )}
      </div>
      {/* Right-aligned controls group: Metronome + Settings */}
      <div className="right-controls-group">
        <MetronomeSplitControl
          enabled={metronomeEnabled}
          onToggle={() => onMetronomeToggle(!metronomeEnabled)}
          preferences={preferences}
          onPreferencesChange={setPreferences}
          timeSignature={{ numerator: timeSignature.numerator, denominator: timeSignature.denominator }}
          appearance="drums"
          toggleClassName="metronome-button"
          toggleActiveClassName="active"
        />

        {/* Settings Button */}
        <div className="settings-button-container">
          <button
            ref={settingsButtonRef}
            className="settings-button"
            onClick={onSettingsClick}
            type="button"
            aria-label="Open settings"
            title="Playback settings"
          >
            <span className="material-symbols-outlined">settings</span>
          </button>
          {showSettings && playbackSettings && onSettingsChange && onSettingsClose && (
            <SettingsMenu
              isOpen={showSettings}
              onClose={onSettingsClose}
              settings={playbackSettings}
              onSettingsChange={onSettingsChange}
              buttonRef={settingsButtonRef}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default PlaybackControls;

