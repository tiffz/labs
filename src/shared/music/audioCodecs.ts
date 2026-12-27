import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import type { ExportFormat } from './exportTypes';
import { encodeMp3FromPcm } from './mp3Encoder';

/** The installed version, from package.json (vite.config.ts), so an update cannot move one without the other. */
declare const __FFMPEG_CORE_VERSION__: string;

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoadPromise: Promise<FFmpeg> | null = null;

function ensureFfmpegLoaded(): Promise<FFmpeg> {
  if (ffmpegInstance) {
    return Promise.resolve(ffmpegInstance);
  }
  if (ffmpegLoadPromise) {
    return ffmpegLoadPromise;
  }
  ffmpegLoadPromise = (async () => {
    const ffmpeg = new FFmpeg();
    const base = `https://unpkg.com/@ffmpeg/core@${__FFMPEG_CORE_VERSION__}/dist/esm`;
    const coreURL = await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript');
    const wasmURL = await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm');
    await ffmpeg.load({ coreURL, wasmURL });
    ffmpegInstance = ffmpeg;
    return ffmpeg;
  })();
  return ffmpegLoadPromise;
}

export function audioBufferToWav(buffer: AudioBuffer): Blob {
  const length = buffer.length;
  const numberOfChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const arrayBuffer = new ArrayBuffer(44 + length * numberOfChannels * 2);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + length * numberOfChannels * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numberOfChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numberOfChannels * 2, true);
  view.setUint16(32, numberOfChannels * 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, length * numberOfChannels * 2, true);

  let offset = 44;
  for (let i = 0; i < length; i += 1) {
    for (let channel = 0; channel < numberOfChannels; channel += 1) {
      const sample = Math.max(-1, Math.min(1, buffer.getChannelData(channel)[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

export function audioBufferToMp3(buffer: AudioBuffer, bitrate = 160): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      const channels = [buffer.getChannelData(0)];
      if (buffer.numberOfChannels > 1) channels.push(buffer.getChannelData(1));
      const bytes = encodeMp3FromPcm(channels, buffer.sampleRate, bitrate);
      resolve(new Blob([new Uint8Array(bytes)], { type: 'audio/mp3' }));
    } catch (error) {
      reject(error);
    }
  });
}

async function transcodeWavBlob(
  wavBlob: Blob,
  target: 'ogg' | 'flac'
): Promise<Blob> {
  const ffmpeg = await ensureFfmpegLoaded();
  const inName = `input-${Date.now()}.wav`;
  const outName = `output-${Date.now()}.${target}`;
  await ffmpeg.writeFile(inName, await fetchFile(wavBlob));
  if (target === 'ogg') {
    await ffmpeg.exec(['-i', inName, '-c:a', 'libvorbis', '-qscale:a', '5', outName]);
  } else {
    await ffmpeg.exec(['-i', inName, '-c:a', 'flac', outName]);
  }
  const data = await ffmpeg.readFile(outName);
  await ffmpeg.deleteFile(inName);
  await ffmpeg.deleteFile(outName);
  const bytes =
    data instanceof Uint8Array
      ? data
      : typeof data === 'string'
        ? new TextEncoder().encode(data)
        : new Uint8Array(data as ArrayBuffer);
  return new Blob([new Uint8Array(bytes)], { type: target === 'ogg' ? 'audio/ogg' : 'audio/flac' });
}

export async function encodeAudioBuffer(
  buffer: AudioBuffer,
  format: ExportFormat,
  options?: { mp3BitrateKbps?: number }
): Promise<Blob> {
  if (format === 'wav') return audioBufferToWav(buffer);
  if (format === 'mp3') return audioBufferToMp3(buffer, options?.mp3BitrateKbps ?? 160);
  if (format === 'ogg' || format === 'flac') {
    const wavBlob = audioBufferToWav(buffer);
    return transcodeWavBlob(wavBlob, format);
  }
  throw new Error(`Unsupported audio format: ${format}`);
}
