import { useAppStore } from '../store/useAppStore.js';
import { api } from '../utils/apiClient.js';
import { getAudioStreamUrl } from '../utils/audioHelper.js';

const SPOTIFY_OR_SAAVN_URL_RE = /(open\.spotify\.com\/(playlist|s|album)\/|spotify\.link\/|spoti\.fi\/|jiosaavn\.com\/)/i;
const SPOTIFY_URL_RE = /(open\.spotify\.com\/(playlist|s|album)\/|spotify\.link\/|spoti\.fi\/)/i;
const NEGATIVE_PATTERN = /karaoke|cover|sped up|tribute|lofi|zzang|originally performed|instrumental/i;
const CONCURRENCY = 3;

export function isSupportedPlaylistUrl(url) {
  return SPOTIFY_OR_SAAVN_URL_RE.test(String(url || '').trim());
}

function cleanText(val) {
  return String(val || '').replace(/\u00a0/g, ' ').trim();
}

function parseLine(line) {
  let query = line;
  let artistHint = '';
  const sepIdx = line.lastIndexOf(' - ');
  if (sepIdx > 0) {
    query = line.slice(0, sepIdx).trim();
    artistHint = line.slice(sepIdx + 3).trim().toLowerCase();
  } else if (line.includes('-')) {
    const fallbackIdx = line.lastIndexOf('-');
    query = line.slice(0, fallbackIdx).trim();
    artistHint = line.slice(fallbackIdx + 1).trim().toLowerCase();
  }
  return { query, artistHint };
}

function normalizeResolvedTrack(finalTrack) {
  const resolvedUrl = getAudioStreamUrl(finalTrack);
  const img500 =
    finalTrack.album?.cover_xl ||
    finalTrack.album?.cover ||
    finalTrack.image?.[2]?.url ||
    finalTrack.image?.[2]?.link ||
    finalTrack.image?.[0]?.url ||
    finalTrack.image?.[0]?.link ||
    '';

  return {
    ...finalTrack,
    id: finalTrack.id,
    title: finalTrack.title || finalTrack.name,
    name: finalTrack.title || finalTrack.name,
    artist: { name: finalTrack.artist?.name || finalTrack.primaryArtists },
    primaryArtists: finalTrack.artist?.name || finalTrack.primaryArtists,
    album: {
      title: finalTrack.album?.title || finalTrack.album?.name || '',
      name: finalTrack.album?.title || finalTrack.album?.name || '',
      cover_medium: finalTrack.album?.cover_medium || img500,
      cover_xl: img500,
      cover: img500,
    },
    image: finalTrack.image,
    downloadUrl: finalTrack.downloadUrl,
    preview: resolvedUrl || finalTrack.preview || '',
  };
}

class PlaylistImportManagerSingleton {
  constructor() {
    this.urlAbortController = null;
    this.importAbortController = null;
    this.activeUrlPromise = null;
    this.activeUrlTarget = '';
    this.lastFetchedName = '';
    this.jobSeq = 0;
  }

  abortUrlFetch() {
    if (this.urlAbortController) {
      this.urlAbortController.abort();
      this.urlAbortController = null;
    }
    const latestState = useAppStore.getState().playlistImport;
    if (latestState.status === 'FETCHING_URL') {
      useAppStore.getState().setImportState({ status: 'IDLE' });
    }
  }

  /**
   * Fetch tracks list from a Spotify or JioSaavn URL.
   * Deduplicates identical in-flight fetches so background import can await it seamlessly.
   */
  async fetchPlaylistFromUrl(rawUrl) {
    const url = String(rawUrl || '').trim();
    if (!isSupportedPlaylistUrl(url)) {
      throw new Error('Please enter a valid Spotify or JioSaavn playlist URL.');
    }

    if (this.activeUrlPromise && this.activeUrlTarget === url) {
      return this.activeUrlPromise;
    }

    if (this.urlAbortController) {
      this.urlAbortController.abort();
    }
    const controller = new AbortController();
    this.urlAbortController = controller;
    this.activeUrlTarget = url;

    const store = useAppStore.getState();
    const isCurrentlyImporting = store.playlistImport.status === 'IMPORTING';
    if (!isCurrentlyImporting) {
      store.setImportState({ status: 'FETCHING_URL', error: '' });
    } else {
      store.setImportDraft({ error: '' });
    }

    const promise = (async () => {
      try {
        let tracksString = '';
        let fetchedName = '';

        if (SPOTIFY_URL_RE.test(url)) {
          const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
          const apiUrl = `${origin}/api/fetchPlaylist?format=json&playlistUrl=${encodeURIComponent(url)}`;
          const response = await fetch(apiUrl, {
            signal: controller.signal,
            headers: { 'X-App-Client': 'HearApp' },
          });
          if (!response.ok) {
            const errJson = await response.json().catch(() => ({}));
            throw new Error(errJson.error || `Spotify fetch failed: ${response.status}`);
          }
          const data = await response.json();
          fetchedName = cleanText(data.name);
          if (Array.isArray(data.tracks)) {
            tracksString = data.tracks
              .map(t => `${cleanText(t.title)} - ${cleanText(t.artists)}`)
              .filter(line => line && line !== '-')
              .join('\n');
          } else if (typeof data.tracks === 'string') {
            tracksString = cleanText(data.tracks);
          }
        } else if (url.includes('jiosaavn.com/')) {
          const res = await api.get('playlists', {
            params: { link: url },
            signal: controller.signal,
            abortKey: false,
          });
          const playlistData = res?.data || res;
          fetchedName = cleanText(playlistData?.title || playlistData?.name);
          const songs = playlistData?.songs || res?.results || [];
          if (songs.length > 0) {
            tracksString = songs
              .map(s => `${cleanText(s.title || s.name)} - ${cleanText(s.primaryArtists || s.artist?.name)}`)
              .filter(line => line && line !== '-')
              .join('\n');
          } else {
            throw new Error('Could not parse songs from JioSaavn playlist.');
          }
        }

        if (!tracksString) {
          throw new Error('No tracks were found in this playlist link.');
        }

        const latestState = useAppStore.getState().playlistImport;
        const shouldReplaceName =
          fetchedName &&
          (!latestState.draftName ||
            latestState.draftName === 'Imported Mix' ||
            latestState.draftName === this.lastFetchedName);
        if (fetchedName) {
          this.lastFetchedName = fetchedName;
        }

        const nextText = latestState.draftText
          ? `${latestState.draftText}\n${tracksString}`
          : tracksString;

        useAppStore.getState().setImportState({
          status: latestState.status === 'IMPORTING' ? 'IMPORTING' : 'IDLE',
          draftName: shouldReplaceName ? fetchedName : latestState.draftName,
          draftText: nextText,
          draftUrl: '',
          error: '',
        });

        return { name: fetchedName, tracksString: nextText };
      } catch (err) {
        if (err.name === 'AbortError') {
          throw err;
        }
        const latestState = useAppStore.getState().playlistImport;
        useAppStore.getState().setImportState({
          status: latestState.status === 'IMPORTING' ? 'IMPORTING' : 'IDLE',
          error: err.message || 'Could not load playlist from URL.',
        });
        throw err;
      } finally {
        if (this.urlAbortController === controller) {
          this.urlAbortController = null;
        }
        if (this.activeUrlPromise === promise) {
          this.activeUrlPromise = null;
          this.activeUrlTarget = '';
        }
      }
    })();

    this.activeUrlPromise = promise;
    return promise;
  }

  async _matchSingleLine(line, signal) {
    const { query, artistHint } = parseLine(line);
    if (!query) return null;

    const tryQuery = async (searchStr) => {
      const data = await api.searchSongs(searchStr, 1, 10, { signal, abortKey: false });
      const results = data?.data?.results || data?.results || data?.data || [];
      if (!Array.isArray(results) || results.length === 0) return null;

      const filteredResults = results.filter((r) => {
        const title = r.title || r.name || '';
        const artist = r.artist?.name || r.primaryArtists || '';
        return !NEGATIVE_PATTERN.test(`${title} ${artist}`.toLowerCase());
      });

      let finalTrack = filteredResults[0] || results[0];
      if (artistHint && filteredResults.length > 0) {
        const exactMatch = filteredResults.find((r) => {
          const artists = (r.artist?.name || r.primaryArtists || '').toLowerCase();
          const primaryArtist = artistHint.split(',')[0].trim();
          return (
            artists.includes(artistHint) ||
            artistHint.includes(artists) ||
            (primaryArtist && artists.includes(primaryArtist))
          );
        });
        if (exactMatch) finalTrack = exactMatch;
      }

      return finalTrack ? normalizeResolvedTrack(finalTrack) : null;
    };

    const primaryMatch = await tryQuery(query);
    if (primaryMatch) return primaryMatch;

    // Strip soundtracks / movie tags like "(From ...)" or "[Tamil]" and retry with primary artist
    const simplifiedTitle = query.replace(/\s*(?:\([^)]*\)|\[[^\]]*\])/g, '').trim();
    if (simplifiedTitle && simplifiedTitle !== query) {
      const primaryArtist = artistHint.split(',')[0].trim();
      return tryQuery(primaryArtist ? `${simplifiedTitle} ${primaryArtist}` : simplifiedTitle);
    }

    return null;
  }

  /**
   * Starts importing tracks in the background. Safe to close/minimize modal or navigate away.
   */
  async startImport({ name, url, text, minimizeOnStart = false } = {}) {
    const state = useAppStore.getState().playlistImport;
    if (state.status === 'IMPORTING') return;

    const jobId = ++this.jobSeq;
    const controller = new AbortController();
    this.importAbortController = controller;
    this._currentOrderedTracks = [];
    this._activeJobName = (name ?? state.draftName ?? 'Imported Mix').trim() || 'Imported Mix';

    if (minimizeOnStart) {
      useAppStore.getState().setImportState({ isModalOpen: false });
    }

    let rawText = String(text ?? state.draftText ?? '').trim();
    const rawUrl = String(url ?? state.draftUrl ?? '').trim();

    // Allow 1-click import directly from a pasted URL even if tracks haven't loaded yet
    if (!rawText && isSupportedPlaylistUrl(rawUrl)) {
      try {
        const loaded = await this.fetchPlaylistFromUrl(rawUrl);
        if (jobId !== this.jobSeq || controller.signal.aborted) return;
        rawText = String(loaded?.tracksString || '').trim();
        if (loaded?.name && (!name || name === 'Imported Mix')) {
          this._activeJobName = loaded.name;
        }
      } catch (err) {
        if (err.name === 'AbortError' || jobId !== this.jobSeq) return;
        useAppStore.getState().setImportState({
          status: 'ERROR',
          error: err.message || 'Could not fetch playlist URL.',
        });
        return;
      }
    }

    const lines = rawText
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length === 0) {
      useAppStore.getState().setImportState({
        status: 'IDLE',
        error: 'Paste a playlist link or at least one "Song - Artist" line.',
      });
      return;
    }

    this._currentOrderedTracks = new Array(lines.length).fill(null);

    useAppStore.getState().setImportState({
      status: 'IMPORTING',
      activePlaylistName: this._activeJobName,
      current: 0,
      total: lines.length,
      resolvedCount: 0,
      failed: 0,
      currentTrackLabel: lines[0],
      error: '',
      completedPlaylist: null,
    });

    let nextIndex = 0;
    let processed = 0;
    let resolvedCount = 0;
    let failed = 0;

    const worker = async () => {
      while (!controller.signal.aborted && jobId === this.jobSeq) {
        const idx = nextIndex++;
        if (idx >= lines.length) break;

        const line = lines[idx];
        useAppStore.getState().setImportState({
          currentTrackLabel: line,
        });

        try {
          const matched = await this._matchSingleLine(line, controller.signal);
          if (controller.signal.aborted || jobId !== this.jobSeq) break;

          if (matched) {
            this._currentOrderedTracks[idx] = matched;
            resolvedCount++;
          } else {
            failed++;
          }
        } catch (err) {
          if (err.name === 'AbortError' || controller.signal.aborted || jobId !== this.jobSeq) {
            break;
          }
          console.error(`[PlaylistImportManager] Failed on track "${line}":`, err);
          failed++;
        }

        processed++;
        useAppStore.getState().setImportState({
          current: processed,
          resolvedCount,
          failed,
        });
      }
    };

    const workerCount = Math.min(CONCURRENCY, lines.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    if (jobId !== this.jobSeq || controller.signal.aborted) {
      return;
    }

    const resolvedTracks = this._currentOrderedTracks.filter(Boolean);
    if (this.importAbortController === controller) {
      this.importAbortController = null;
    }

    if (resolvedTracks.length > 0) {
      const newPlaylist = {
        id: `imported_${Date.now()}`,
        name: this._activeJobName || 'Imported Mix',
        tracks: resolvedTracks,
      };
      useAppStore.getState().savePlaylist(newPlaylist);
      useAppStore.getState().setImportState({
        status: 'COMPLETED',
        completedPlaylist: newPlaylist,
        currentTrackLabel: '',
        draftUrl: '',
        draftText: '',
        draftName: 'Imported Mix',
        error: '',
      });
    } else {
      useAppStore.getState().setImportState({
        status: 'ERROR',
        error: 'No matching tracks could be resolved. Try simplifying track titles.',
        currentTrackLabel: '',
      });
    }
  }

  /**
   * Cancels any running import. Optionally keeps already-resolved tracks as a playlist.
   */
  cancelImport({ keepResolved = true } = {}) {
    this.jobSeq++;
    if (this.urlAbortController) {
      this.urlAbortController.abort();
      this.urlAbortController = null;
    }
    if (this.importAbortController) {
      this.importAbortController.abort();
      this.importAbortController = null;
    }

    const resolvedTracks = Array.isArray(this._currentOrderedTracks)
      ? this._currentOrderedTracks.filter(Boolean)
      : [];
    this._currentOrderedTracks = [];

    if (keepResolved && resolvedTracks.length > 0) {
      const partialPlaylist = {
        id: `imported_${Date.now()}`,
        name: this._activeJobName || 'Imported Mix',
        tracks: resolvedTracks,
      };
      useAppStore.getState().savePlaylist(partialPlaylist);
      useAppStore.getState().setImportState({
        status: 'COMPLETED',
        completedPlaylist: partialPlaylist,
        currentTrackLabel: '',
        draftUrl: '',
        draftText: '',
        draftName: 'Imported Mix',
      });
    } else {
      useAppStore.getState().setImportState({
        status: 'IDLE',
        current: 0,
        total: 0,
        resolvedCount: 0,
        failed: 0,
        currentTrackLabel: '',
      });
    }
  }
}

export const PlaylistImportManager = new PlaylistImportManagerSingleton();
