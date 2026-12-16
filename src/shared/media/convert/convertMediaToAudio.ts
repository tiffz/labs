import { audioBufferToWav } from '../../music/audioCodecs';
import { encodeMp3FromPcm } from '../../music/mp3Encoder';
import { conversionTarget, type LabsAudioConversionFormat } from './mediaDownloadFormats';
import type { Mp3EncodeRequest, Mp3EncodeResponse } from './mp3Encode.worker';

/**
 * Turn any audio or video file the browser can decode into an MP3 or WAV.
 *
 * The browser's own decoder (`decodeAudioData`) reads the audio track straight out of MP4, MOV,
 * WebM, M4A and friends, ignoring any video track, so there is no server round trip and no
 * 30 MB ffmpeg download. Measured in Chrome on `e2e/fixtures/encore-take.mov`.
 */

/** 44.1 kHz is the rate every audio tool accepts; the decoder resamples to it. */
export const LABS_CONVERT_SAMPLE_RATE = 44100;
const MP3_KBPS = 192;

export class LabsMediaConvertError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'LabsMediaConvertError';
  }
}

async function decode(bytes: ArrayBuffer): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(1, 1, LABS_CONVERT_SAMPLE_RATE);
  try {
    return await ctx.decodeAudioData(bytes);
  } catch (cause) {
    throw new LabsMediaConvertError(
      "We couldn't read the audio in this file. It may have no sound, or use a format this browser can't open.",
      { cause },
    );
  }
}

/** Fold surround (5.1 and up) to stereo with the browser's standard speaker downmix. */
async function downmixToStereo(buffer: AudioBuffer): Promise<AudioBuffer> {
  if (buffer.numberOfChannels <= 2) return buffer;
  const ctx = new OfflineAudioContext(2, buffer.length, buffer.sampleRate);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start();
  return ctx.startRendering();
}

function channelsOf(buffer: AudioBuffer): Float32Array[] {
  const out: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    // Copy: the worker takes ownership of what we transfer.
    out.push(new Float32Array(buffer.getChannelData(c)));
  }
  return out;
}

function encodeMp3InWorker(request: Mp3EncodeRequest): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./mp3Encode.worker.ts', import.meta.url), { type: 'module' });
    const finish = () => worker.terminate();
    worker.onmessage = (event: MessageEvent<Mp3EncodeResponse>) => {
      finish();
      if (event.data.ok) resolve(event.data.bytes);
      else reject(new LabsMediaConvertError(`MP3 encoding failed: ${event.data.message}`));
    };
    worker.onerror = (event) => {
      finish();
      reject(new LabsMediaConvertError(`MP3 encoding failed: ${event.message}`));
    };
    worker.postMessage(request, request.channels.map((c) => c.buffer));
  });
}

async function encodeMp3(buffer: AudioBuffer): Promise<Uint8Array> {
  const request: Mp3EncodeRequest = {
    channels: channelsOf(buffer),
    sampleRate: buffer.sampleRate,
    kbps: MP3_KBPS,
  };
  if (typeof Worker === 'undefined') {
    return encodeMp3FromPcm(request.channels, request.sampleRate, request.kbps);
  }
  return encodeMp3InWorker(request);
}

/** Encode an already-decoded buffer. Exported for callers that render audio themselves. */
export async function encodeAudioBufferAs(
  buffer: AudioBuffer,
  format: LabsAudioConversionFormat,
): Promise<Blob> {
  const stereo = await downmixToStereo(buffer);
  const { mimeType } = conversionTarget(format);
  if (format === 'wav') return audioBufferToWav(stereo);
  const bytes = await encodeMp3(stereo);
  return new Blob([new Uint8Array(bytes)], { type: mimeType });
}

/** Extract the audio of any decodable audio/video file and encode it as `format`. */
export async function convertMediaToAudio(
  source: Blob | ArrayBuffer,
  format: LabsAudioConversionFormat,
): Promise<Blob> {
  const bytes = source instanceof Blob ? await source.arrayBuffer() : source;
  const decoded = await decode(bytes);
  if (decoded.length === 0) {
    throw new LabsMediaConvertError('This file has no audio to save.');
  }
  return encodeAudioBufferAs(decoded, format);
}
