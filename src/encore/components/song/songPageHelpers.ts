import type { SpotifySearchTrack } from '../../spotify/spotifyApi';
import type { EncoreSong } from '../../types';
import { encoreHairline, encoreRadius, encoreShadowSurface } from '../../theme/encoreUiTokens';

export function newSong(): EncoreSong {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    title: '',
    artist: '',
    journalMarkdown: '',
    createdAt: now,
    updatedAt: now,
  };
}

export function trackLabel(t: SpotifySearchTrack): string {
  const artists = t.artists?.map((a) => a.name).join(', ') ?? '';
  return `${t.name} · ${artists}`;
}

/** Shared elevated surface for song hero + lower sections (Performances, Practice). */
export const encoreSongPageCardPaperSx = {
  p: 0,
  width: 1,
  minWidth: 0,
  borderRadius: encoreRadius,
  border: 1,
  borderColor: encoreHairline,
  boxShadow: encoreShadowSurface,
  bgcolor: 'background.paper',
} as const;

export const encoreSongPageCardPaddingSx = {
  px: { xs: 2.25, sm: 3 },
  pt: { xs: 2.25, sm: 3 },
  pb: { xs: 2.25, sm: 3 },
} as const;
