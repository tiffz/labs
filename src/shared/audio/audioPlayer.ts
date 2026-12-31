import { startClick } from './clickService';
import { QueuedSounds } from './queuedSounds';
import { createReverb, updateReverbLevel, convertReverbStrengthToWetLevel, type ReverbNodes } from './reverb';

/**
 * Configuration for the audio player
 */
export interface AudioPlayerConfig {
  /** Map of sound names to URLs for loading */
  soundUrls?: Record<string, string>;
  /** URL for metronome click sound */
  clickUrl?: string;
  /** URL for reverb impulse response */
  reverbImpulseUrl?: string;
  /** Whether to enable reverb by default */
  enableReverb?: boolean;
  /**
   * Borrow an existing AudioContext instead of minting one. When set, this player
   * shares the owner's clock (ADR 0025 single transport) and must NOT own its lifecycle:
   * it skips the resume/visibility handlers and never closes the context on `destroy`.
   */
  externalContext?: AudioContext;
}

/**
 * Audio player using Web Audio API for precise timing and volume control
 * Preloads sounds and provides a simple play interface with dynamic volume
 *
 * RELIABILITY FEATURES:
 * - Automatically resumes suspended AudioContext (browser autoplay policy compliance)
 * - Handles visibility changes to prevent audio issues when tab is backgrounded
 * - Provides health check API for playback system to verify audio is working
 */
export class AudioPlayer {
  private audioContext: AudioContext | null = null;
  /** False when the context is borrowed (ADR 0025) — do not close it or manage its lifecycle. */
  private ownsContext = true;
  private buffers: Map<string, AudioBuffer> = new Map();
  private clickBuffer: AudioBuffer | null = null;
  private isInitialized = false;
  /** Every sound queued or playing; `startAt` tells the two apart. */
  private activeSources: Set<{ source: AudioBufferSourceNode; gain: GainNode; startAt: number }> =
    new Set();
  private readonly queuedClicks = new QueuedSounds();
  private reverbNodes: ReverbNodes | null = null;
  private reverbStrength: number = 0;
  private visibilityChangeHandler: (() => void) | null = null;
  private stateChangeHandler: (() => void) | null = null;
  private config: AudioPlayerConfig;

  constructor(config: AudioPlayerConfig = {}) {
    this.config = config;
  }

  /**
   * Initialize the audio context and load all sounds
   * Must be called after user interaction (e.g., button click)
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) return;

    try {
      if (this.config.externalContext) {
        // Borrowed context (ADR 0025 single transport): share the owner's clock and
        // leave its lifecycle — resume, visibility, close — to the owner.
        this.audioContext = this.config.externalContext;
        this.ownsContext = false;
      } else {
        // Create AudioContext
        const AudioContextClass =
          window.AudioContext ||
          (window as typeof window & { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.audioContext = new AudioContextClass();
        this.ownsContext = true;

        // Set up visibility change handler to resume audio when tab becomes visible
        this.visibilityChangeHandler = () => {
          if (document.visibilityState === 'visible' && this.audioContext?.state === 'suspended') {
            this.audioContext.resume().catch(err => {
              console.warn('Failed to resume AudioContext on visibility change:', err);
            });
          }
        };
        document.addEventListener('visibilitychange', this.visibilityChangeHandler);

        // Only auto-resume when the tab is visible. Blind resume after background
        // suspend dumps any notes clamped to a frozen clock as a loud blast.
        this.stateChangeHandler = () => {
          if (
            this.audioContext?.state === 'suspended' &&
            typeof document !== 'undefined' &&
            document.visibilityState === 'visible'
          ) {
            this.audioContext.resume().catch(err => {
              console.warn('Failed to resume suspended AudioContext:', err);
            });
          }
        };
        this.audioContext.addEventListener('statechange', this.stateChangeHandler);
      }

      // Load all configured sounds
      const loadPromises: Promise<void>[] = [];

      if (this.config.soundUrls) {
        for (const [name, url] of Object.entries(this.config.soundUrls)) {
          loadPromises.push(this.loadSound(name, url));
        }
      }

      // Load click sound if provided
      if (this.config.clickUrl) {
        loadPromises.push(
          (async () => {
            const response = await fetch(this.config.clickUrl!);
            const arrayBuffer = await response.arrayBuffer();
            this.clickBuffer = await this.audioContext!.decodeAudioData(arrayBuffer);
          })()
        );
      }

      await Promise.all(loadPromises);

      // Initialize reverb nodes if enabled
      if (this.config.enableReverb !== false) {
        this.reverbNodes = await createReverb(
          this.audioContext,
          this.config.reverbImpulseUrl,
          0
        );
        this.reverbNodes.wetGain.connect(this.audioContext.destination);
        this.reverbNodes.dryGain.connect(this.audioContext.destination);
      }

      this.isInitialized = true;
    } catch (err) {
      console.error('Error initializing audio:', err);
    }
  }

  /**
   * Load a sound from URL
   */
  private async loadSound(name: string, url: string): Promise<void> {
    if (!this.audioContext) return;

    try {
      const response = await fetch(url);
      const arrayBuffer = await response.arrayBuffer();
      const audioBuffer = await this.audioContext.decodeAudioData(arrayBuffer);
      this.buffers.set(name, audioBuffer);
    } catch (err) {
      console.error(`Error loading sound ${name}:`, err);
    }
  }

  /**
   * Dynamically load additional sounds after initialization
   */
  async loadAdditionalSounds(soundUrls: Record<string, string>): Promise<void> {
    if (!this.audioContext) {
      await this.initialize();
    }

    const loadPromises: Promise<void>[] = [];
    for (const [name, url] of Object.entries(soundUrls)) {
      if (!this.buffers.has(name)) {
        loadPromises.push(this.loadSound(name, url));
      }
    }

    await Promise.all(loadPromises);
  }

  /**
   * Ensure the AudioContext is running (not suspended)
   * This MUST be called before any playback to handle browser autoplay policies
   * and recovery from tab backgrounding
   *
   * @returns Promise that resolves to true if audio is ready, false otherwise
   */
  async ensureResumed(): Promise<boolean> {
    if (!this.isInitialized) {
      await this.initialize();
    }

    if (!this.audioContext) {
      return false;
    }

    // If context is suspended, try to resume it
    if (this.audioContext.state === 'suspended') {
      try {
        await this.audioContext.resume();
      } catch (err) {
        console.error('Failed to resume AudioContext:', err);
        return false;
      }
    }

    // If context is closed, we can't recover - would need to reinitialize
    if (this.audioContext.state === 'closed') {
      console.error('AudioContext is closed and cannot be resumed');
      return false;
    }

    return this.audioContext.state === 'running';
  }

  /**
   * Check if audio is currently healthy and ready for playback
   * @returns true if AudioContext exists and is in 'running' state
   */
  isHealthy(): boolean {
    return this.isInitialized && this.audioContext !== null && this.audioContext.state === 'running';
  }

  /**
   * Get current AudioContext state for debugging/monitoring
   * @returns The current state or 'uninitialized' if not yet created
   */
  getState(): AudioContextState | 'uninitialized' {
    if (!this.audioContext) {
      return 'uninitialized';
    }
    return this.audioContext.state;
  }

  /**
   * Get the AudioContext for advanced usage
   */
  getAudioContext(): AudioContext | null {
    return this.audioContext;
  }

  /**
   * Set reverb strength (0-100)
   * @param strength - Reverb strength from 0 (no reverb) to 100 (full reverb)
   */
  setReverbStrength(strength: number): void {
    this.reverbStrength = Math.max(0, Math.min(100, strength));

    if (this.reverbNodes) {
      const wetLevel = convertReverbStrengthToWetLevel(this.reverbStrength);
      updateReverbLevel(this.reverbNodes.wetGain, this.reverbNodes.dryGain, wetLevel);
    }
  }

  /**
   * Shared buffer playback helper with optional absolute start time. Clicks are not tracked as
   * active, so stopping the drums leaves them ringing; `stopAll` calls off the ones still queued.
   */
  private playBuffer(
    buffer: AudioBuffer,
    volume: number,
    duration?: number,
    startTime?: number,
    isClick: boolean = false,
    playbackRate: number = 1,
  ): void {
    if (!this.audioContext) return;
    try {
      const source = this.audioContext.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = playbackRate;

      const gainNode = this.audioContext.createGain();
      const now = this.audioContext.currentTime;
      const startAt = Math.max(startTime ?? now, now);
      gainNode.gain.setValueAtTime(Math.max(0, Math.min(1, volume)), startAt);

      // Only apply fade-out for very short notes (< 0.15 seconds / 150ms)
      if (duration !== undefined && duration > 0 && duration < 0.15) {
        const fadeStartTime = startAt + duration * 0.8;
        const fadeEndTime = startAt + duration;
        gainNode.gain.setValueAtTime(volume, fadeStartTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, fadeEndTime);
      }

      // Connect audio chain with reverb support
      if (this.reverbNodes && this.reverbStrength > 0) {
        source.connect(gainNode);
        gainNode.connect(this.reverbNodes.dryGain);
        gainNode.connect(this.reverbNodes.convolver);
      } else {
        source.connect(gainNode);
        gainNode.connect(this.audioContext.destination);
      }

      const entry = { source, gain: gainNode, startAt };
      if (isClick) this.queuedClicks.add(source, startAt);
      else this.activeSources.add(entry);

      source.onended = () => {
        if (!isClick) {
          this.activeSources.delete(entry);
        }
        source.disconnect();
        gainNode.disconnect();
      };

      if (isClick) startClick(source, startAt);
      else source.start(startAt);

      if (duration !== undefined && duration > 0 && duration < 0.15) {
        source.stop(startAt + duration + 0.01);
      }
    } catch (err) {
      console.error('Error playing buffer:', err);
    }
  }

  /**
   * Play a sound by name with optional volume control
   * @param soundName - The name of the sound to play
   * @param volume - Volume level (0.0 to 1.0), defaults to 1.0
   * @param duration - Optional duration in seconds for the note (used for fade-out on very short notes)
   */
  async play(soundName: string, volume: number = 1.0, duration?: number): Promise<void> {
    if (soundName === 'rest') return;

    const isReady = await this.ensureResumed();
    if (!isReady || !this.audioContext) return;

    const buffer = this.buffers.get(soundName);
    if (!buffer) {
      console.warn(`Sound "${soundName}" not loaded`);
      return;
    }
    this.playBuffer(buffer, volume, duration);
  }

  /**
   * Fast path: play a loaded sound immediately if context is already running.
   * Does not call ensureResumed(), so callers should use this in hot loops only
   * after initialization/startup already succeeded.
   *
   * @param startTime - Optional precise AudioContext time to start playback.
   *   When omitted the sound starts at `audioContext.currentTime`.
   */
  playNowIfReady(soundName: string, volume: number = 1.0, duration?: number, startTime?: number): void {
    if (!this.audioContext || this.audioContext.state !== 'running') return;
    const buffer = this.buffers.get(soundName);
    if (!buffer) return;
    this.playBuffer(buffer, volume, duration, startTime);
  }

  /**
   * Play a metronome click sound
   * @param volume - Volume level (0.0 to 1.0), defaults to 1.0
   */
  async playClick(volume: number = 1.0): Promise<void> {
    const isReady = await this.ensureResumed();
    if (!isReady || !this.audioContext || !this.clickBuffer) return;
    this.playBuffer(this.clickBuffer, volume, undefined, undefined, true);
  }

  /**
   * Fast path: play click immediately when context is already running.
   *
   * @param startTime - Optional precise AudioContext time.
   */
  playClickNowIfReady(volume: number = 1.0, startTime?: number, playbackRate: number = 1): void {
    if (!this.audioContext || this.audioContext.state !== 'running' || !this.clickBuffer) return;
    this.playBuffer(this.clickBuffer, volume, undefined, startTime, true, playbackRate);
  }

  /**
   * Stop all currently playing sounds (but not metronome clicks).
   *
   * @param atTime - Optional AudioContext time at which sources should stop.
   *   When provided, sources are scheduled to stop at that future time
   *   (for look-ahead choke) and remain tracked so a later immediate
   *   stop() can still cancel them. When omitted, sources stop immediately.
   */
  stopAllSounds(atTime?: number): void {
    const ctx = this.audioContext;
    for (const entry of this.activeSources) {
      try {
        if (atTime !== undefined) {
          entry.source.stop(atTime);
        } else if (ctx) {
          const now = ctx.currentTime;
          const rampEnd = now + 0.015;
          entry.gain.gain.cancelScheduledValues(now);
          entry.gain.gain.setValueAtTime(entry.gain.gain.value, now);
          entry.gain.gain.linearRampToValueAtTime(0, rampEnd);
          entry.source.stop(rampEnd);
        } else {
          entry.source.stop();
        }
      } catch {
        // Source may have already ended
      }
    }
    if (atTime === undefined) {
      this.activeSources.clear();
    }
  }

  /**
   * Stop every tracked sound that has not started yet, so it never sounds. Sounds already playing
   * ring out.
   *
   * For look-ahead schedulers: a pause, a seek or a tempo change makes the hits queued ahead wrong,
   * and the longer the horizon, the more of them there are.
   */
  cancelPendingSounds(): void {
    const ctx = this.audioContext;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const entry of this.activeSources) {
      if (entry.startAt <= now) continue;
      try {
        entry.source.stop();
      } catch {
        // Already stopped
      }
      this.activeSources.delete(entry);
    }
  }

  /**
   * A second player with this one's clock and the sounds it has loaded so far. Choking or stopping
   * one leaves the other playing. Null until this player has an AudioContext.
   */
  createVoice(): AudioPlayer | null {
    if (!this.audioContext) return null;
    const voice = new AudioPlayer({ externalContext: this.audioContext, enableReverb: false });
    voice.audioContext = this.audioContext;
    voice.ownsContext = false;
    voice.buffers = new Map(this.buffers);
    voice.isInitialized = true;
    return voice;
  }

  /** Stop every sound, and call off the metronome clicks still queued; one already heard rings out. */
  stopAll(): void {
    this.stopAllSounds();
    this.queuedClicks.cancel();
  }

  /**
   * Clean up resources when audio player is no longer needed
   */
  destroy(): void {
    if (this.visibilityChangeHandler) {
      document.removeEventListener('visibilitychange', this.visibilityChangeHandler);
      this.visibilityChangeHandler = null;
    }

    if (this.stateChangeHandler && this.audioContext) {
      this.audioContext.removeEventListener('statechange', this.stateChangeHandler);
      this.stateChangeHandler = null;
    }

    this.stopAll();

    if (this.reverbNodes) {
      this.reverbNodes.cleanup();
      this.reverbNodes = null;
    }

    if (this.audioContext) {
      // Only close a context we own — a borrowed one (ADR 0025) belongs to the chord
      // session; closing it here would kill chord playback too.
      if (this.ownsContext) {
        this.audioContext.close().catch(err => {
          console.warn('Error closing AudioContext:', err);
        });
      }
      this.audioContext = null;
    }

    this.buffers.clear();
    this.clickBuffer = null;
    this.isInitialized = false;
    this.ownsContext = true;
  }
}

/**
 * Create a pre-configured audio player for metronome-only usage
 */
export function createMetronomePlayer(clickUrl: string): AudioPlayer {
  return new AudioPlayer({
    clickUrl,
    enableReverb: false,
  });
}
