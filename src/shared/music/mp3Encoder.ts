// @ts-expect-error - lamejs package has no maintained types
import * as lamejs from 'lamejsfixbug121';

/**
 * The one lamejs call site. Pure PCM in, MP3 bytes out, no DOM, so a Web Worker can import it
 * without pulling in ffmpeg or AudioBuffer. `audioBufferToMp3` and the download converter's
 * worker both go through here.
 */

interface LameJsEncoder {
  encodeBuffer(left: Int16Array, right: Int16Array): Int8Array | undefined;
  flush(): Int8Array | undefined;
}

interface LameJsLibrary {
  Mp3Encoder: new (channels: number, sampleRate: number, kbps: number) => LameJsEncoder;
}

function toInt16(channel: Float32Array): Int16Array {
  const out = new Int16Array(channel.length);
  for (let i = 0; i < channel.length; i += 1) {
    const s = Math.max(-1, Math.min(1, channel[i]!));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

/**
 * Encode 1 or 2 channels of float PCM as MP3. Throws on empty input or more than 2 channels:
 * downmix first (see `downmixToStereo`), because lamejs silently writes garbage past stereo.
 */
export function encodeMp3FromPcm(
  channels: readonly Float32Array[],
  sampleRate: number,
  kbps: number,
): Uint8Array {
  const channelCount = channels.length;
  if (channelCount < 1 || channelCount > 2) {
    throw new Error(`MP3 needs 1 or 2 channels, got ${channelCount}`);
  }
  const length = channels[0]!.length;
  if (length === 0) throw new Error('Audio buffer is empty');

  const Mp3Encoder = (lamejs as unknown as LameJsLibrary).Mp3Encoder;
  if (!Mp3Encoder || typeof Mp3Encoder !== 'function') {
    throw new Error('MP3 encoder not available');
  }

  const left = toInt16(channels[0]!);
  const right = channelCount > 1 ? toInt16(channels[1]!) : left;
  const encoder = new Mp3Encoder(channelCount, sampleRate, kbps);
  const blockSize = 1152;
  const parts: Int8Array[] = [];
  for (let i = 0; i < length; i += blockSize) {
    const chunk = encoder.encodeBuffer(left.subarray(i, i + blockSize), right.subarray(i, i + blockSize));
    if (chunk && chunk.length > 0) parts.push(chunk);
  }
  const tail = encoder.flush();
  if (tail && tail.length > 0) parts.push(tail);
  if (parts.length === 0) throw new Error('MP3 encoding produced no data');

  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), offset);
    offset += part.length;
  }
  return out;
}
