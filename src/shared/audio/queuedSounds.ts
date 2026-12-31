/**
 * Sounds started ahead of time on an audio clock, so the ones still waiting can be called off. A
 * source that nobody keeps hold of sounds however long ago playback stopped.
 */
export class QueuedSounds {
  private sounds: { source: AudioScheduledSourceNode; startAt: number }[] = [];

  add(source: AudioScheduledSourceNode | undefined, startAt: number): void {
    if (!source) return;
    this.sounds = this.sounds.filter(isWaiting);
    this.sounds.push({ source, startAt });
  }

  /** Stop every sound that has not started, so it never does. Sounds already playing ring out. */
  cancel(): void {
    for (const sound of this.sounds) {
      if (!isWaiting(sound)) continue;
      try {
        sound.source.stop();
      } catch {
        // Already stopped
      }
    }
    this.sounds = [];
  }
}

function isWaiting({ source, startAt }: { source: AudioScheduledSourceNode; startAt: number }): boolean {
  return startAt > source.context.currentTime;
}
