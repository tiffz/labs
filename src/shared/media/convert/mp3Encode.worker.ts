/**
 * Off-main-thread MP3 encoding. lamejs runs at roughly 30-50x real time, so a 5-minute take
 * would freeze the page (and its spinner) for several seconds on the main thread.
 */
import { encodeMp3FromPcm } from '../../music/mp3Encoder';

export interface Mp3EncodeRequest {
  channels: Float32Array[];
  sampleRate: number;
  kbps: number;
}

export type Mp3EncodeResponse = { ok: true; bytes: Uint8Array } | { ok: false; message: string };

// Typed locally: a `/// <reference lib="webworker" />` would leak worker globals into every file.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Mp3EncodeRequest>) => void) | null;
  postMessage: (message: Mp3EncodeResponse, transfer?: Transferable[]) => void;
};

scope.onmessage = (event) => {
  const { channels, sampleRate, kbps } = event.data;
  try {
    const bytes = encodeMp3FromPcm(channels, sampleRate, kbps);
    const response: Mp3EncodeResponse = { ok: true, bytes };
    scope.postMessage(response, [bytes.buffer]);
  } catch (error) {
    const response: Mp3EncodeResponse = {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
    scope.postMessage(response);
  }
};
