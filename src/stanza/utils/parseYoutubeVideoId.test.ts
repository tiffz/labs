import { describe, expect, it } from 'vitest';
import { parseYoutubeVideoId } from './parseYoutubeVideoId';

describe('parseYoutubeVideoId', () => {
  it('accepts bare 11-char ids', () => {
    expect(parseYoutubeVideoId('dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });

  it('parses watch URLs', () => {
    expect(parseYoutubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });

  it.each([
    'https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=abc',
    'https://www.youtube.com/live/dQw4w9WgXcQ?si=abc',
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    'https://youtube.com/shorts/dQw4w9WgXcQ',
    'youtube.com/watch?v=dQw4w9WgXcQ',
    'youtu.be/dQw4w9WgXcQ?t=42',
  ])('parses %s', (url) => {
    expect(parseYoutubeVideoId(url)).toBe('dQw4w9WgXcQ');
  });

  it.each(['my drum song', 'https://example.com/watch?v=dQw4w9WgXcQ', 'https://notyoutube.com/watch?v=dQw4w9WgXcQ', 'youtube.com/live/tooLongToBeAnId'])(
    'rejects %s',
    (input) => {
      expect(parseYoutubeVideoId(input)).toBeNull();
    },
  );
});
