/** Extract an 11-character YouTube video id from a bare id or common watch / short / embed URLs. */
export function parseYoutubeVideoId(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;
  try {
    // Phones and chat apps often drop the scheme: `youtube.com/watch?v=…`.
    const u = new URL(/^https?:/i.test(s) ? s : `https://${s.replace(/^\/\//, '')}`);
    const host = u.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\//, '').split('/')[0] ?? '';
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (/^(?:(?:www|m|music)\.)?youtube(?:-nocookie)?\.com$/.test(host)) {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const inPath = u.pathname.match(/^\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})(?:\/|$)/);
      if (inPath?.[1]) return inPath[1];
    }
  } catch {
    /* invalid URL */
  }
  return null;
}
