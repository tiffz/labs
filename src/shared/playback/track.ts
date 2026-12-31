/**
 * Track - Encapsulates a single instrument track with its events and gain control
 * 
 * Each track has:
 * - Its own list of note events
 * - Its own instrument instance
 * - Its own gain control (for mixing)
 * - Shared transport (they all sync to the same clock)
 */

import type { Instrument } from './instruments';
import type { NoteEvent } from './types';
import type { Transport } from './transport';

/** A note this late still plays; an edit on the beat leaves its note a hair in the past. */
export const LATE_NOTE_SEC = 0.01;

export class Track {
  readonly id: string;
  private instrument: Instrument;
  private gainNode: GainNode;
  private events: NoteEvent[] = [];
  /**
   * Notes queued and still to come, after the last one due. Beats count from the start across every
   * loop, so they hold through a change of tempo or length.
   */
  private queued: { beat: number; at: number }[] = [];
  private muted: boolean = false;
  
  constructor(
    id: string,
    instrument: Instrument,
    audioContext: AudioContext,
    destination: AudioNode
  ) {
    this.id = id;
    this.instrument = instrument;
    
    // Create gain node for track volume control
    this.gainNode = audioContext.createGain();
    this.gainNode.gain.value = 1.0;
    
    // Connect: instrument -> gainNode -> destination
    instrument.connect(this.gainNode);
    this.gainNode.connect(destination);
  }
  
  /**
   * Set the note events for this track
   * Events are sorted by beat position for efficient scheduling
   */
  setEvents(events: NoteEvent[]): void {
    this.events = events.slice().sort((a, b) => a.beatPosition - b.beatPosition);
  }
  
  /**
   * Get the current events
   */
  getEvents(): NoteEvent[] {
    return this.events;
  }
  
  /**
   * Schedule notes within a beat range
   * 
   * @param fromBeat - Start of range (inclusive)
   * @param toBeat - End of range (exclusive)
   * @param transport - Transport for timing conversion
   * @param loopNumber - Which loop we're scheduling for (absolute loop number)
   */
  scheduleNotesInRange(
    fromBeat: number,
    toBeat: number,
    transport: Transport,
    loopNumber: number
  ): void {
    if (this.muted) return;
    
    const tempo = transport.tempo;
    const now = transport.getCurrentTime();
    while (this.queued.length > 1 && this.queued[1].at <= now) this.queued.shift();
    
    for (const event of this.events) {
      const beatPosition = event.beatPosition;
      
      // Skip if not in range
      if (beatPosition < fromBeat || beatPosition >= toBeat) continue;
      
      // Skip if already queued. The look-ahead can run passes past the one playing.
      const beat = loopNumber * transport.loopDurationBeats + beatPosition;
      const last = this.queued.at(-1);
      if (last && beat <= last.beat + 1e-6) continue;
      
      const audioTime = transport.beatToAudioTime(beat);
      if (audioTime < now - LATE_NOTE_SEC) continue; // Too late to play
      
      // Schedule each note in the event
      event.notes.forEach(note => {
        // Convert beat duration to seconds
        const durationSeconds = note.duration * (60 / tempo);
        
        this.instrument.playNote({
          frequency: note.frequency,
          startTime: audioTime,
          duration: durationSeconds,
          velocity: note.velocity ?? 0.8,
        });
      });
      
      this.queued.push({ beat, at: audioTime });
    }
  }
  
  /**
   * Set track muted state
   */
  setMuted(muted: boolean): void {
    this.muted = muted;
  }
  
  /**
   * Get track muted state
   */
  isMuted(): boolean {
    return this.muted;
  }
  
  /**
   * Set track volume (0-1)
   */
  setVolume(volume: number, audioContext: AudioContext): void {
    const now = audioContext.currentTime;
    this.gainNode.gain.setValueAtTime(this.gainNode.gain.value, now);
    this.gainNode.gain.linearRampToValueAtTime(volume, now + 0.05);
  }
  
  /**
   * Get track volume
   */
  getVolume(): number {
    return this.gainNode.gain.value;
  }
  
  /**
   * Before an edit: call off the notes due after `now`, to be queued again as edited. The one clock
   * reading decides both, so no beat is played twice or lost.
   */
  cancelPending(now: number): void {
    this.instrument.cancelPending(now);
    this.queued = this.queued.filter((note) => note.at <= now);
  }
  
  /**
   * Stop all sounds on this track
   */
  stopAll(fadeTimeMs: number = 50): void {
    this.instrument.stopAll(fadeTimeMs);
    this.queued = [];
  }
  
  /**
   * Set a new instrument for this track
   */
  setInstrument(newInstrument: Instrument): void {
    // Stop and disconnect old instrument
    this.instrument.stopAll(30);
    this.instrument.disconnect();
    
    // Connect new instrument
    this.instrument = newInstrument;
    newInstrument.connect(this.gainNode);
    
    // Reset scheduling to reschedule with new instrument
    this.queued = [];
  }
  
  /**
   * Get the instrument
   */
  getInstrument(): Instrument {
    return this.instrument;
  }
  
  /**
   * Clean up track resources
   */
  dispose(): void {
    this.instrument.stopAll(10);
    this.instrument.disconnect();
    if (this.instrument.dispose) {
      this.instrument.dispose();
    }
    this.gainNode.disconnect();
  }
}
