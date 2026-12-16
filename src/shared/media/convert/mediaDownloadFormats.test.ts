import { describe, expect, it } from 'vitest';
import { labsDownloadFormatOptions, replaceFileExtension } from './mediaDownloadFormats';

const ids = (source: Parameters<typeof labsDownloadFormatOptions>[0]) =>
  labsDownloadFormatOptions(source).map((o) => o.id);

describe('labsDownloadFormatOptions', () => {
  it('offers a video the original plus both audio formats', () => {
    const options = labsDownloadFormatOptions({ mimeType: 'video/quicktime', fileName: 'Bedroom demo' });
    expect(options.map((o) => o.id)).toEqual(['original', 'mp3', 'wav']);
    expect(options[0]).toMatchObject({ label: 'Original video', hint: 'MOV file, as uploaded' });
  });

  it('never offers the format the file already is', () => {
    expect(ids({ mimeType: 'audio/mpeg', fileName: 'Take' })).toEqual(['original', 'wav']);
    expect(ids({ mimeType: 'audio/x-wav' })).toEqual(['original', 'mp3']);
    expect(ids({ fileName: 'Mix.WAV' })).toEqual(['original', 'mp3']);
    expect(ids({ mimeType: 'audio/mp4', fileName: 'Logic bounce.m4a' })).toEqual(['original', 'mp3', 'wav']);
  });

  it('falls back to the extension when the MIME type is missing or generic', () => {
    expect(ids({ mimeType: 'application/octet-stream', fileName: 'clip.mp4' })).toEqual(['original', 'mp3', 'wav']);
    expect(labsDownloadFormatOptions({ fileName: 'clip.mp4' })[0]?.label).toBe('Original video');
  });

  it('gives files that are not media no menu at all', () => {
    expect(ids({ mimeType: 'application/pdf', fileName: 'Chart.pdf' })).toEqual([]);
    expect(ids({ fileName: 'Notes' })).toEqual([]);
    expect(ids({})).toEqual([]);
  });

  it('trusts a caller that knows the file is media even with no type', () => {
    const options = labsDownloadFormatOptions({ fileName: 'Take 3', knownMedia: true });
    expect(options.map((o) => o.id)).toEqual(['original', 'mp3', 'wav']);
    expect(options[0]).toMatchObject({ label: 'Original file', hint: 'As uploaded' });
  });
});

describe('replaceFileExtension', () => {
  it('swaps a media extension', () => {
    expect(replaceFileExtension('Bedroom demo.mov', 'mp3')).toBe('Bedroom demo.mp3');
    expect(replaceFileExtension('a.b.M4A', 'wav')).toBe('a.b.wav');
  });

  it('keeps dots that are part of the name', () => {
    expect(replaceFileExtension('Demo v2.1', 'mp3')).toBe('Demo v2.1.mp3');
    expect(replaceFileExtension('Take', 'wav')).toBe('Take.wav');
  });

  it('never returns a bare extension', () => {
    expect(replaceFileExtension('  ', 'mp3')).toBe('Download.mp3');
    expect(replaceFileExtension('.mov', 'mp3')).toBe('Download.mp3');
  });
});
