import { describe, expect, it } from 'vitest';
import { describeStanzaSaveError } from './describeStanzaSaveError';

describe('describeStanzaSaveError', () => {
  it('points to a normal window when Safari refuses to store a file', () => {
    // Copied from the live site in a private WebKit window. Dexie repeats the browser's message.
    const seen = new Error(
      'Error preparing Blob/File data to be stored in object store\n UnknownError: Error preparing Blob/File data to be stored in object store',
    );
    const copy = describeStanzaSaveError(seen);
    expect(copy).toContain('Open Stanza in a normal window');
    expect(copy).not.toMatch(/object store|UnknownError/);
  });

  it('leaves every other error as it was', () => {
    expect(describeStanzaSaveError(new Error('This Drive file was not found'))).toBe('This Drive file was not found');
    expect(describeStanzaSaveError('offline')).toBe('offline');
  });

  it('uses plain words when an edit fails, but still names the private window', () => {
    expect(describeStanzaSaveError(new Error('AbortError: disk'), 'Try again.')).toBe('Try again.');
    expect(describeStanzaSaveError(new Error('Error preparing Blob/File data'), 'Try again.')).toContain('normal window');
  });
});
