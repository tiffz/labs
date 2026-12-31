import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import SkipToMain from '../shared/components/SkipToMain';
import AnchoredPopover from '../shared/components/AnchoredPopover';
import type { TimeSignature } from '../shared/rhythm/types';
import {
  getDefaultBeatGrouping,
  parseBeatGrouping,
} from '../shared/rhythm/timeSignatureUtils';
import { BpmControl } from './components/BpmControl';
import { SubdivisionMixer } from './components/SubdivisionMixer';
import { TimeSignatureControl } from './components/TimeSignatureControl';
import { BeatDisplay } from './components/BeatDisplay';
import { SongProfileManager } from './components/SongProfileManager';
import { CountInOverlay } from './components/CountInOverlay';
import PulseTooltip from './components/PulseTooltip';
import { MetronomeEngine } from './engine/MetronomeEngine';
import type { SubdivisionVolumes, SubdivisionChannel, BeatEvent, VoiceMode, SubdivisionLevel } from './engine/types';
import { eighthBaseSlotsPerEighth, slotsPerBeat, VOICE_SUBDIV_MIN_DUR } from './engine/types';
import { useSongProfiles, loadLastSession, saveLastSession } from './hooks/useSongProfiles';
import { useSpacebarPlayback } from './hooks/useSpacebarPlayback';
import {
  ensureAudibleSubdivisionVolumes,
  subdivisionLevelFor,
  translateSubdivisionLevel,
} from './subdivisionLevel';
import type { SongProfile } from './storage/pulseStorage';
import { readUrlParams, hasUrlParams, useUrlSync } from './hooks/useUrlParams';
import { createAppAnalytics } from '../shared/utils/analytics';
import { requestWakeLock, releaseWakeLock } from '../shared/audio/wakeLock';

const analytics = createAppAnalytics('count');
const DEFAULT_BPM = 120;
const DEFAULT_TIME_SIG: TimeSignature = { numerator: 4, denominator: 4 };
const DEFAULT_VOLUMES: SubdivisionVolumes = {
  accent: 1.0,
  quarter: 0.8,
  eighth: 0.6,
  sixteenth: 0.0,
};

function getInitialState() {
  const fromUrl = hasUrlParams() ? readUrlParams() : null;
  const saved = fromUrl ? null : loadLastSession();
  const baseVolumes = fromUrl?.volumes ?? saved?.volumes ?? { ...DEFAULT_VOLUMES };
  const timeSignature = fromUrl?.timeSignature ?? saved?.timeSignature ?? DEFAULT_TIME_SIG;
  const subdivisionLevel = subdivisionLevelFor(
    timeSignature,
    fromUrl ? fromUrl.subdivisionLevel : saved?.subdivisionLevel,
  );
  const volumes = fromUrl
    ? ensureAudibleSubdivisionVolumes(baseVolumes, subdivisionLevel)
    : baseVolumes;

  return {
    bpm: fromUrl?.bpm ?? saved?.bpm ?? DEFAULT_BPM,
    timeSignature,
    volumes,
    beatGrouping: fromUrl?.beatGrouping ?? saved?.beatGrouping ?? undefined,
    subdivisionLevel,
    voiceMode: fromUrl?.voiceMode,
    voiceGain: fromUrl?.voiceGain,
    clickGain: fromUrl?.clickGain,
    drumGain: fromUrl?.drumGain,
    channelVoiceMutes: fromUrl?.channelVoiceMutes,
    channelClickMutes: fromUrl?.channelClickMutes,
    channelDrumMutes: fromUrl?.channelDrumMutes,
  };
}

function computeSubdivsPerMeasure(ts: TimeSignature, groupingStr: string | undefined, level: SubdivisionLevel): number {
  const groups = groupingStr
    ? (parseBeatGrouping(groupingStr) ?? getDefaultBeatGrouping(ts))
    : getDefaultBeatGrouping(ts);
  const isEighthBase = ts.denominator === 8;
  let total = 0;
  if (isEighthBase) {
    const slots = eighthBaseSlotsPerEighth(level);
    for (const g of groups) total += g * slots;
  } else {
    const slots = slotsPerBeat(level);
    for (const g of groups) total += g * slots;
  }
  return total;
}

const POPOVER_PAPER_BASE_SX = {
  color: 'var(--pulse-text)',
  fontFamily: 'var(--pulse-mono)',
  overflowY: 'auto' as const,
  p: '14px',
};

const POPOVER_PAPER_SX = {
  ...POPOVER_PAPER_BASE_SX,
  maxHeight: 420,
  width: 380,
};

const ABOUT_PAPER_SX = {
  ...POPOVER_PAPER_BASE_SX,
  maxHeight: '80vh',
  width: 420,
};

export default function App() {
  const initial = useRef(getInitialState()).current;
  const [bpm, setBpm] = useState(initial.bpm);
  const [timeSignature, setTimeSignature] = useState<TimeSignature>(initial.timeSignature);
  const [volumes, setVolumes] = useState<SubdivisionVolumes>(initial.volumes);
  const [subdivisionLevel, setSubdivisionLevel] = useState<SubdivisionLevel>(initial.subdivisionLevel);
  const timeSignatureRef = useRef(timeSignature);
  const subdivisionLevelRef = useRef(subdivisionLevel);
  /** Default click-only: spoken counting is opt-in via the mixer or a saved profile / URL. */
  const [voiceGain, setVoiceGain] = useState(initial.voiceGain ?? 0);
  const [clickGain, setClickGain] = useState(initial.clickGain ?? 0.5);
  const [drumGain, setDrumGain] = useState(initial.drumGain ?? 0);
  const [channelVoiceMutes, setChannelVoiceMutes] = useState<Set<SubdivisionChannel>>(initial.channelVoiceMutes ?? new Set());
  const [channelClickMutes, setChannelClickMutes] = useState<Set<SubdivisionChannel>>(initial.channelClickMutes ?? new Set());
  const [channelDrumMutes, setChannelDrumMutes] = useState<Set<SubdivisionChannel>>(initial.channelDrumMutes ?? new Set());
  const [beatGrouping, setBeatGrouping] = useState<string | undefined>(initial.beatGrouping);
  const [playing, setPlaying] = useState(false);
  const [currentBeat, setCurrentBeat] = useState<BeatEvent | null>(null);
  const [voiceMode, setVoiceMode] = useState<VoiceMode>(initial.voiceMode ?? 'counting');

  /** Remounts the time signature control, so its half-typed grouping gives way to the profile's. */
  const [profileLoads, setProfileLoads] = useState(0);
  const [profileAnchor, setProfileAnchor] = useState<HTMLElement | null>(null);
  const [aboutAnchor, setAboutAnchor] = useState<HTMLElement | null>(null);
  const aboutHoverTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const aboutPinned = useRef(false);
  const [titleAnim, setTitleAnim] = useState<'' | 'is-counting-in' | 'is-resting'>('');
  const [showCountIn, setShowCountIn] = useState(false);
  const [countInBeat, setCountInBeat] = useState<number | null>(null);
  const [countInExiting, setCountInExiting] = useState(false);

  const subdivCount = useMemo(
    () => computeSubdivsPerMeasure(timeSignature, beatGrouping, subdivisionLevel),
    [timeSignature, beatGrouping, subdivisionLevel],
  );

  const voiceSubdivMuted = useMemo(() => {
    const secsPerQuarter = 60 / bpm;
    let slotDur: number;
    if (timeSignature.denominator === 8) {
      slotDur = (secsPerQuarter / 2) / eighthBaseSlotsPerEighth(subdivisionLevel);
    } else if (subdivisionLevel === 'swing8') {
      slotDur = secsPerQuarter / 3;
    } else {
      slotDur = secsPerQuarter / slotsPerBeat(subdivisionLevel);
    }
    const hasSubdivisions = subdivisionLevel !== 1;
    return hasSubdivisions && voiceGain > 0 && slotDur < VOICE_SUBDIV_MIN_DUR;
  }, [bpm, timeSignature, subdivisionLevel, voiceGain]);

  const [perBeatVolumes, setPerBeatVolumes] = useState<number[]>(() =>
    Array(subdivCount).fill(1.0),
  );

  useEffect(() => {
    setPerBeatVolumes(Array(subdivCount).fill(1.0));
  }, [subdivCount]);

  useUrlSync({
    bpm, timeSignature, subdivisionLevel, voiceMode,
    voiceGain, clickGain, drumGain, beatGrouping,
    volumes, channelVoiceMutes, channelClickMutes, channelDrumMutes,
  });

  const engineRef = useRef<MetronomeEngine | null>(null);

  const getEngine = useCallback(() => {
    if (!engineRef.current) {
      engineRef.current = new MetronomeEngine();
    }
    return engineRef.current;
  }, []);

  const profiles = useSongProfiles();

  useEffect(() => {
    saveLastSession({ bpm, timeSignature, volumes, beatGrouping, subdivisionLevel });
  }, [bpm, timeSignature, volumes, beatGrouping, subdivisionLevel]);

  const titleAnimTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const countInExitTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const playStartRef = useRef<number>(0);

  const startCountIn = useCallback(async () => {
    const engine = getEngine();
    engine.onBeat((evt) => setCurrentBeat(evt));
    setShowCountIn(true);
    setCountInBeat(null);
    setCountInExiting(false);

    await engine.start({
      bpm,
      timeSignature,
      volumes,
      beatGrouping,
      voiceGain,
      clickGain,
      drumGain,
      perBeatVolumes,
      voiceMode,
      subdivisionLevel,
      channelVoiceMutes: [...channelVoiceMutes],
      channelClickMutes: [...channelClickMutes],
      channelDrumMutes: [...channelDrumMutes],
      countInMeasures: 1,
      onCountInBeat: (beatNum) => setCountInBeat(beatNum),
      onCountInComplete: () => {
        setCountInExiting(true);
        countInExitTimer.current = setTimeout(() => {
          setShowCountIn(false);
          setCountInExiting(false);
          setTitleAnim('');
          setCountInBeat(null);
        }, 300);
      },
    });

    setPlaying(true);
    requestWakeLock();
    playStartRef.current = Date.now();
    analytics.trackEvent('playback_start', {
      bpm,
      time_signature: `${timeSignature.numerator}/${timeSignature.denominator}`,
      subdivision_level: subdivisionLevel,
      voice_mode: voiceMode,
      count_in: true,
    });
  }, [bpm, timeSignature, volumes, beatGrouping, voiceGain, clickGain, drumGain, perBeatVolumes, voiceMode, subdivisionLevel, channelVoiceMutes, channelClickMutes, channelDrumMutes, getEngine]);

  const handleTitleClick = useCallback(() => {
    if (titleAnim) return;
    if (!playing) {
      setTitleAnim('is-counting-in');
      titleAnimTimer.current = setTimeout(() => startCountIn(), 600);
    } else {
      setTitleAnim('is-resting');
      titleAnimTimer.current = setTimeout(() => setTitleAnim(''), 800);
    }
  }, [playing, titleAnim, startCountIn]);

  const handlePlay = useCallback(async () => {
    const engine = getEngine();
    if (playing) {
      engine.stop();
      releaseWakeLock();
      setPlaying(false);
      setCurrentBeat(null);
      setShowCountIn(false);
      setCountInExiting(false);
      setTitleAnim('');
      setCountInBeat(null);
      analytics.trackSessionEnd(playStartRef.current);
      return;
    }
    engine.onBeat((evt) => setCurrentBeat(evt));
    await engine.start({
      bpm,
      timeSignature,
      volumes,
      beatGrouping,
      voiceGain,
      clickGain,
      drumGain,
      perBeatVolumes,
      voiceMode,
      subdivisionLevel,
      channelVoiceMutes: [...channelVoiceMutes],
      channelClickMutes: [...channelClickMutes],
      channelDrumMutes: [...channelDrumMutes],
    });
    setPlaying(true);
    requestWakeLock();
    playStartRef.current = Date.now();
    analytics.trackEvent('playback_start', {
      bpm,
      time_signature: `${timeSignature.numerator}/${timeSignature.denominator}`,
      subdivision_level: subdivisionLevel,
      voice_mode: voiceMode,
    });
  }, [playing, bpm, timeSignature, volumes, beatGrouping, voiceGain, clickGain, drumGain, perBeatVolumes, voiceMode, subdivisionLevel, channelVoiceMutes, channelClickMutes, channelDrumMutes, getEngine]);

  const handleCountInClose = useCallback(() => {
    const engine = getEngine();
    engine.stop();
    releaseWakeLock();
    setShowCountIn(false);
    setCountInExiting(false);
    setTitleAnim('');
    setCountInBeat(null);
    setPlaying(false);
    setCurrentBeat(null);
  }, [getEngine]);

  const handleBpmChange = useCallback((newBpm: number) => {
    setBpm(newBpm);
    engineRef.current?.setTempo(newBpm);
  }, []);

  const handleTimeSignatureChange = useCallback((ts: TimeSignature, grouping?: string) => {
    const prevTs = timeSignatureRef.current;
    const prevLevel = subdivisionLevelRef.current;
    const nextLevel = translateSubdivisionLevel(prevTs, ts, prevLevel);
    timeSignatureRef.current = ts;
    subdivisionLevelRef.current = nextLevel;

    setTimeSignature(ts);
    setBeatGrouping(ts.denominator === 4 ? undefined : grouping);
    engineRef.current?.setTimeSignature(ts, ts.denominator === 4 ? undefined : grouping);

    if (nextLevel !== prevLevel) {
      setSubdivisionLevel(nextLevel);
      engineRef.current?.setSubdivisionLevel(nextLevel);
      setVolumes((prev) => {
        const next = ensureAudibleSubdivisionVolumes(prev, nextLevel);
        if (next === prev) return prev;
        engineRef.current?.setSubdivisionVolumes(next);
        return next;
      });
    }
  }, []);

  const handleVolumesChange = useCallback((v: SubdivisionVolumes) => {
    setVolumes(v);
    engineRef.current?.setSubdivisionVolumes(v);
  }, []);

  const handleSubdivisionLevelChange = useCallback((level: SubdivisionLevel) => {
    subdivisionLevelRef.current = level;
    setSubdivisionLevel(level);
    setVolumes((prev) => {
      const next = ensureAudibleSubdivisionVolumes(prev, level);
      engineRef.current?.setSubdivisionVolumes(next);
      return next;
    });
    engineRef.current?.setSubdivisionLevel(level);
  }, []);

  const handleVoiceGain = useCallback((v: number) => {
    setVoiceGain(v);
    engineRef.current?.setVoiceGain(v);
  }, []);

  const handleClickGain = useCallback((v: number) => {
    setClickGain(v);
    engineRef.current?.setClickGain(v);
  }, []);

  const handleChannelVoiceMute = useCallback((channel: SubdivisionChannel, muted: boolean) => {
    setChannelVoiceMutes(prev => {
      const next = new Set(prev);
      if (muted) next.add(channel); else next.delete(channel);
      engineRef.current?.setChannelVoiceMutes(next);
      return next;
    });
  }, []);

  const handleChannelClickMute = useCallback((channel: SubdivisionChannel, muted: boolean) => {
    setChannelClickMutes(prev => {
      const next = new Set(prev);
      if (muted) next.add(channel); else next.delete(channel);
      engineRef.current?.setChannelClickMutes(next);
      return next;
    });
  }, []);

  const handleDrumGain = useCallback((v: number) => {
    setDrumGain(v);
    engineRef.current?.setDrumGain(v);
  }, []);

  const handleChannelDrumMute = useCallback((channel: SubdivisionChannel, muted: boolean) => {
    setChannelDrumMutes(prev => {
      const next = new Set(prev);
      if (muted) next.add(channel); else next.delete(channel);
      engineRef.current?.setChannelDrumMutes(next);
      return next;
    });
  }, []);

  const handleVoiceModeChange = useCallback((mode: VoiceMode) => {
    setVoiceMode(mode);
    engineRef.current?.setVoiceMode(mode);
  }, []);

  const handleBeatVolumeChange = useCallback((beatIndex: number, volume: number) => {
    setPerBeatVolumes((prev) => {
      const next = [...prev];
      next[beatIndex] = volume;
      engineRef.current?.setPerBeatVolumes(next);
      return next;
    });
  }, []);

  const handleLoadProfile = useCallback((profile: SongProfile) => {
    // Profiles saved before subdivisions were stored have none: translate the current one by meaning.
    const level = profile.subdivisionLevel !== undefined
      ? subdivisionLevelFor(profile.timeSignature, profile.subdivisionLevel)
      : translateSubdivisionLevel(timeSignatureRef.current, profile.timeSignature, subdivisionLevelRef.current);
    timeSignatureRef.current = profile.timeSignature;
    subdivisionLevelRef.current = level;
    setBpm(profile.bpm);
    setTimeSignature(profile.timeSignature);
    setVolumes(profile.volumes);
    setBeatGrouping(profile.beatGrouping);
    setSubdivisionLevel(level);
    setProfileLoads((n) => n + 1);
    setProfileAnchor(null);
    if (engineRef.current) {
      engineRef.current.setTempo(profile.bpm);
      engineRef.current.setTimeSignature(profile.timeSignature, profile.beatGrouping);
      engineRef.current.setSubdivisionVolumes(profile.volumes);
      engineRef.current.setSubdivisionLevel(level);
    }
    analytics.trackEvent('profile_load', { bpm: profile.bpm });
  }, []);

  useSpacebarPlayback(handlePlay);

  useEffect(() => {
    return () => {
      releaseWakeLock();
      clearTimeout(titleAnimTimer.current);
      clearTimeout(countInExitTimer.current);
      clearTimeout(aboutHoverTimer.current);
    };
  }, []);

  const aboutAnchorRef = useRef(aboutAnchor);
  aboutAnchorRef.current = aboutAnchor;
  useEffect(() => {
    if (!aboutAnchor || !aboutPinned.current) return;
    const handleClickAway = (e: MouseEvent) => {
      const target = e.target as Node;
      const paper = document.querySelector('.pulse-about-popover');
      if (paper?.contains(target)) return;
      if (aboutAnchorRef.current?.contains(target)) return;
      aboutPinned.current = false;
      setAboutAnchor(null);
    };
    window.addEventListener('mousedown', handleClickAway);
    return () => window.removeEventListener('mousedown', handleClickAway);
  }, [aboutAnchor]);

  const profilesOpen = Boolean(profileAnchor);
  const aboutOpen = Boolean(aboutAnchor);

  return (
    <div className="pulse-app">
      <SkipToMain />
      <header className="pulse-header">
        <div className="pulse-title-row">
          <h1 className={`pulse-title ${titleAnim}`}>
            <button type="button" className="pulse-title-btn" onClick={handleTitleClick}>
              {"COUNT ME IN".split("").map((ch, i) => (
                <span key={i} className="pulse-title-letter" style={{ animationDelay: `${i * 50}ms` }}>
                  {ch === " " ? "\u00A0" : ch}
                </span>
              ))}
            </button>
          </h1>
          <button
            className={`pulse-info-trigger ${aboutOpen ? 'is-active' : ''}`}
            type="button"
            aria-label="About this app"
            aria-haspopup="true"
            aria-expanded={aboutOpen}
            onClick={(e) => {
              clearTimeout(aboutHoverTimer.current);
              if (aboutOpen) {
                aboutPinned.current = false;
                setAboutAnchor(null);
              } else {
                aboutPinned.current = true;
                setAboutAnchor(e.currentTarget);
              }
            }}
            onMouseEnter={(e) => {
              if (aboutOpen) return;
              const target = e.currentTarget;
              clearTimeout(aboutHoverTimer.current);
              aboutHoverTimer.current = setTimeout(() => setAboutAnchor(target), 200);
            }}
            onMouseLeave={() => {
              if (aboutPinned.current) return;
              clearTimeout(aboutHoverTimer.current);
              aboutHoverTimer.current = setTimeout(() => setAboutAnchor(null), 300);
            }}
          >
            ?
          </button>
        </div>
        <div className="pulse-header-actions">
          <button
            className={`pulse-header-btn ${profilesOpen ? 'is-active' : ''}`}
            onClick={(e) => setProfileAnchor(profilesOpen ? null : e.currentTarget)}
            type="button"
          >
            PROFILES{profiles.profiles.length > 0 ? ` (${profiles.profiles.length})` : ''}
          </button>
        </div>
      </header>

      <AnchoredPopover
        open={aboutOpen}
        anchorEl={aboutAnchor}
        onClose={() => { aboutPinned.current = false; setAboutAnchor(null); }}
        placement="bottom-start"
        disableRestoreFocus
        disableScrollLock
        marginThreshold={0}
        slotProps={{
          root: { sx: { pointerEvents: 'none' } },
          paper: {
            sx: { ...ABOUT_PAPER_SX, pointerEvents: 'auto' },
            className: 'pulse-header-dropdown',
            onMouseEnter: () => clearTimeout(aboutHoverTimer.current),
            onMouseLeave: () => {
              if (aboutPinned.current) return;
              aboutHoverTimer.current = setTimeout(() => setAboutAnchor(null), 300);
            },
          },
        }}
      >
        <div className="pulse-about-popover">
          <p>
            A metronome that counts out loud. In addition to clicks and drum sounds,
            Count Me In supports spoken beat numbers to help with internalizing counting.
          </p>
          <p>
            Two counting systems: <strong>1 e + a</strong> (standard Western subdivisions)
            and <strong>Takadimi</strong> (rhythmic solf&egrave;ge). Works with simple and
            compound time signatures, custom beat groupings, and swing feel.
          </p>
          <div className="pulse-about-divider" />
          <div className="pulse-about-examples-label">TRY IT</div>
          <ul className="pulse-about-examples">
            <li>
              <a href="/count/?bpm=100&ts=8-8&sub=2&vm=counting&bg=3.3.2">3+3+2 in 8/8</a>
              {' '}Tresillo, son clave, habanera
            </li>
            <li>
              <a href="/count/?bpm=126&ts=7-8&sub=2&vm=counting&bg=2.2.3">7/8 (2+2+3)</a>
              {' '}Balkan/Turkish aksak, prog rock
            </li>
            <li>
              <a href="/count/?bpm=80&ts=5-8&sub=2&vm=counting&bg=3.2">5/8 (3+2)</a>
              {' '}Bulgarian paidushko, Balkan folk
            </li>
            <li>
              <a href="/count/?bpm=80&ts=4-4&sub=4&vm=takadimi">Takadimi in 4/4</a>
              {' '}Rhythmic solf&egrave;ge
            </li>
            <li>
              <a href="/count/?bpm=108&ts=4-4&sub=swing8&vm=takadimi">Swing eighths</a>
              {' '}Swing feel with Takadimi triplets
            </li>
            <li>
              <a href="/count/?bpm=90&ts=12-8&sub=2&vm=counting">12/8 shuffle</a>
              {' '}Blues, gospel, slow ballads
            </li>
          </ul>
        </div>
      </AnchoredPopover>

      <AnchoredPopover
        open={profilesOpen}
        anchorEl={profileAnchor}
        onClose={() => setProfileAnchor(null)}
        placement="bottom-end"
        slotProps={{ paper: { sx: POPOVER_PAPER_SX, className: 'pulse-header-dropdown' } }}
      >
        <div className="pulse-header-dropdown-title">SONG PROFILES</div>
        <SongProfileManager
          currentBpm={bpm}
          currentTimeSignature={timeSignature}
          currentVolumes={volumes}
          currentBeatGrouping={beatGrouping}
          currentSubdivisionLevel={subdivisionLevel}
          profiles={profiles.profiles}
          onSave={async (...args) => {
            const saved = await profiles.save(...args);
            if (saved) analytics.trackEvent('profile_save');
            return saved;
          }}
          onLoad={handleLoadProfile}
          onDelete={profiles.remove}
        />
      </AnchoredPopover>

      <main id="main" className="pulse-main">
        <div className="pulse-top-row">
          <section className="pulse-transport-left">
            <BpmControl bpm={bpm} onChange={handleBpmChange} />
          </section>

          <section className="pulse-transport-center">
            <button
              className={`pulse-play-btn ${playing ? 'is-active' : ''}`}
              onClick={handlePlay}
              aria-label={playing ? 'Stop' : 'Play'}
            >
              {playing ? 'STOP' : 'PLAY'}
            </button>

            <BeatDisplay
              currentBeat={currentBeat}
              timeSignature={timeSignature}
              beatGrouping={beatGrouping}
              playing={playing}
              perBeatVolumes={perBeatVolumes}
              onBeatVolumeChange={handleBeatVolumeChange}
              subdivisionLevel={subdivisionLevel}
              voiceMode={voiceMode}
            />

            <div className="pulse-playback-controls">
              <div className="pulse-sound-toggles">
                <button
                  type="button"
                  className={`pulse-sound-toggle ${voiceGain > 0 ? 'is-active' : ''}`}
                  onClick={() => handleVoiceGain(voiceGain > 0 ? 0 : 1)}
                  aria-label={`VOICE: ${voiceGain > 0 ? 'ON, mute voice' : 'OFF, unmute voice'}`}
                  aria-pressed={voiceGain > 0}
                >
                  {voiceSubdivMuted && (
                    <PulseTooltip title="Subdivision syllables auto-muted at this tempo. only beat numbers are voiced" placement="top">
                      <span className="pulse-tempo-hint" aria-label="Voice subdivision muted">!</span>
                    </PulseTooltip>
                  )}
                  VOICE: {voiceGain > 0 ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  className={`pulse-sound-toggle ${clickGain > 0 ? 'is-active' : ''}`}
                  onClick={() => handleClickGain(clickGain > 0 ? 0 : 0.5)}
                  aria-label={`CLICK: ${clickGain > 0 ? 'ON, mute click' : 'OFF, unmute click'}`}
                  aria-pressed={clickGain > 0}
                >
                  CLICK: {clickGain > 0 ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  className={`pulse-sound-toggle ${drumGain > 0 ? 'is-active' : ''}`}
                  onClick={() => handleDrumGain(drumGain > 0 ? 0 : 0.7)}
                  aria-label={`DRUM: ${drumGain > 0 ? 'ON, mute drum' : 'OFF, unmute drum'}`}
                  aria-pressed={drumGain > 0}
                >
                  DRUM: {drumGain > 0 ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="pulse-voice-mode-toggle" role="radiogroup" aria-label="Counting style">
                <button
                  type="button"
                  className={`pulse-voice-mode-btn ${voiceMode === 'counting' ? 'is-active' : ''}`}
                  onClick={() => handleVoiceModeChange('counting')}
                  role="radio"
                  aria-checked={voiceMode === 'counting'}
                >
                  1 e + a
                </button>
                <button
                  type="button"
                  className={`pulse-voice-mode-btn ${voiceMode === 'takadimi' ? 'is-active' : ''}`}
                  onClick={() => handleVoiceModeChange('takadimi')}
                  role="radio"
                  aria-checked={voiceMode === 'takadimi'}
                >
                  Ta ka di mi
                </button>
              </div>
            </div>
          </section>

          <section className="pulse-transport-right">
            <TimeSignatureControl
              key={profileLoads}
              timeSignature={timeSignature}
              beatGrouping={beatGrouping}
              onChange={handleTimeSignatureChange}
            />
          </section>
        </div>

        <SubdivisionMixer
          volumes={volumes}
          voiceEnabled={voiceGain > 0}
          clickEnabled={clickGain > 0}
          drumEnabled={drumGain > 0}
          channelVoiceMutes={channelVoiceMutes}
          channelClickMutes={channelClickMutes}
          channelDrumMutes={channelDrumMutes}
          subdivisionLevel={subdivisionLevel}
          timeSignature={timeSignature}
          onChange={handleVolumesChange}
          onChannelVoiceMute={handleChannelVoiceMute}
          onChannelClickMute={handleChannelClickMute}
          onChannelDrumMute={handleChannelDrumMute}
          onSubdivisionLevelChange={handleSubdivisionLevelChange}
        />
      </main>

      <footer className="pulse-seo-footer">
        <h2 className="pulse-sr-only">About Count Me In</h2>
        <p className="pulse-seo-description">
          Practice asymmetric rhythms and subdivisions with spoken counting,
          Takadimi syllables, clicks, and drums.
        </p>
        <div className="pulse-seo-links-label">EXAMPLES</div>
        <nav className="pulse-seo-links" aria-label="Example configurations">
          <a href="/count/?bpm=100&ts=8-8&sub=2&vm=counting&bg=3.3.2">3+3+2 in 8/8</a>
          <a href="/count/?bpm=126&ts=7-8&sub=2&vm=counting&bg=2.2.3">7/8 (2+2+3)</a>
          <a href="/count/?bpm=80&ts=5-8&sub=2&vm=counting&bg=3.2">5/8 (3+2)</a>
          <a href="/count/?bpm=80&ts=4-4&sub=4&vm=takadimi">Takadimi in 4/4</a>
          <a href="/count/?bpm=108&ts=4-4&sub=swing8&vm=takadimi">Swing eighths</a>
          <a href="/count/?bpm=90&ts=12-8&sub=2&vm=counting">12/8 shuffle</a>
        </nav>
      </footer>

      {showCountIn && (
        <CountInOverlay
          currentBeat={countInBeat}
          exiting={countInExiting}
          onClose={handleCountInClose}
        />
      )}
    </div>
  );
}
