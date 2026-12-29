import { useEffect, useState } from 'react';
import { ensureSpotifyAccessToken } from '../spotify/pkce';
import { searchTracks, type SpotifySearchTrack } from '../spotify/spotifyApi';

type UseDebouncedSpotifyTrackSearchOptions = {
  query: string;
  clientId: string;
  enabled: boolean;
  limit?: number;
  debounceMs?: number;
};

/** Debounced Spotify track search for Encore dialogs (Add to practice, etc.). */
export function useDebouncedSpotifyTrackSearch({
  query,
  clientId,
  enabled,
  limit = 8,
  debounceMs = 220,
}: UseDebouncedSpotifyTrackSearchOptions): { results: SpotifySearchTrack[]; loading: boolean } {
  const [results, setResults] = useState<SpotifySearchTrack[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled || !clientId) {
      setResults([]);
      setLoading(false);
      return;
    }
    const term = query.trim();
    if (term.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    // Clearing the timer cannot stop a search already sent, so a late answer must also be ignored.
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const token = await ensureSpotifyAccessToken(clientId);
        if (cancelled) return;
        if (!token) {
          setResults([]);
          return;
        }
        const tracks = await searchTracks(token, term, limit);
        if (!cancelled) setResults(tracks);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, debounceMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [clientId, debounceMs, enabled, limit, query]);

  return { results, loading };
}
