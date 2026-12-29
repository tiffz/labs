/** Safari records MP4 and refuses WebM. Asking for the wrong one throws, so ask what it can do. */
const TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'];

/** Records one take. Losing the recording must never lose the score, so it never throws. */
export class TakeRecorder {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];

  start(stream: MediaStream): void {
    if (typeof MediaRecorder === 'undefined') return;
    try {
      const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) this.chunks.push(event.data);
      };
      recorder.start();
      this.recorder = recorder;
    } catch {
      this.recorder = null;
    }
  }

  async stop(): Promise<Blob | null> {
    const recorder = this.recorder;
    this.recorder = null;
    if (!recorder || recorder.state === 'inactive') return null;
    await new Promise<void>((resolve) => {
      recorder.addEventListener('stop', () => resolve(), { once: true });
      recorder.stop();
    });
    return this.chunks.length > 0 ? new Blob(this.chunks, { type: recorder.mimeType }) : null;
  }
}
