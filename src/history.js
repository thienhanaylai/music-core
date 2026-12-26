import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const MAX_SEARCHES = 30;
const MAX_PLAYED = 50;
const YOUTUBE_ID = /^youtube:video(?::([A-Za-z0-9_-]{11})|\/.+\.([A-Za-z0-9_-]{11}))$/;

function videoIdFromUri(uri) {
  const match = YOUTUBE_ID.exec(uri);
  return match ? (match[1] || match[2]) : null;
}

export function normalizePlayedTrack(track) {
  const uri = typeof track?.uri === 'string' ? track.uri.trim().slice(0, 2048) : '';
  if (!uri) return null;
  const videoId = videoIdFromUri(uri);
  let soundcloudUrl = null;
  if (!videoId && uri.startsWith('soundcloud:track:')) {
    try {
      const decoded = Buffer.from(uri.slice('soundcloud:track:'.length), 'base64url').toString('utf8');
      if (decoded.startsWith('https://soundcloud.com/')) soundcloudUrl = decoded.slice(0, 2048);
    } catch {
      /* ignore invalid soundcloud token */
    }
  }
  const source = uri.startsWith('local:track:') ? 'local' : soundcloudUrl ? 'soundcloud' : 'youtube';
  const title = String(track?.title ?? track?.name ?? (videoId ? `YouTube ${videoId}` : 'Không rõ tên bài'))
    .trim().replace(/\s+/g, ' ').slice(0, 300) || 'Không rõ tên bài';
  const rawArtists = Array.isArray(track?.artists) ? track.artists : [];
  const artists = rawArtists
    .map(artist => String(typeof artist === 'string' ? artist : artist?.name ?? '').trim())
    .filter(Boolean)
    .slice(0, 8);
  const album = typeof track?.album === 'string'
    ? track.album.slice(0, 200)
    : (track?.album?.name ? String(track.album.name).slice(0, 200) : null);
  const durationSeconds = Number.isFinite(track?.durationSeconds)
    ? Math.max(0, Math.round(track.durationSeconds))
    : (Number.isFinite(track?.length) ? Math.max(0, Math.round(track.length / 1000)) : null);
  const thumbnail = (typeof track?.thumbnail === 'string' && track.thumbnail.startsWith('https://'))
    ? track.thumbnail.slice(0, 2048)
    : (videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : null);
  return {
    uri,
    id: videoId || soundcloudUrl || uri,
    title,
    artists,
    album,
    durationSeconds,
    thumbnail,
    source,
    url: videoId ? `https://www.youtube.com/watch?v=${videoId}` : soundcloudUrl
  };
}

export class HistoryStore {
  constructor(file) {
    this.file = file;
    this.data = { searches: [], played: [] };
    this.persistChain = Promise.resolve();
    this._load();
  }

  _load() {
    if (!this.file) return;
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8'));
      if (!parsed || typeof parsed !== 'object') return;
      const searches = Array.isArray(parsed.searches) ? parsed.searches : [];
      const played = Array.isArray(parsed.played) ? parsed.played : [];
      this.data.searches = searches
        .filter(item => item && typeof item.query === 'string' && Number.isFinite(item.at))
        .slice(0, MAX_SEARCHES)
        .map(item => ({
          query: item.query.slice(0, 240),
          source: item.source === 'soundcloud' ? 'soundcloud' : 'youtube',
          at: item.at
        }));
      this.data.played = played
        .map(item => {
          const normalized = normalizePlayedTrack(item);
          if (!normalized) return null;
          return {
            ...normalized,
            playedAt: Number.isFinite(item.playedAt) ? item.playedAt : Date.now(),
            plays: Number.isFinite(item.plays) && item.plays > 0 ? Math.min(999, Math.round(item.plays)) : 1
          };
        })
        .filter(Boolean)
        .slice(0, MAX_PLAYED);
    } catch {
      /* missing or invalid history file starts empty */
    }
  }

  _persist() {
    if (!this.file) return Promise.resolve();
    this.persistChain = this.persistChain.then(() => {
      try {
        mkdirSync(path.dirname(this.file), { recursive: true });
        const temp = `${this.file}.tmp`;
        writeFileSync(temp, JSON.stringify(this.data), { mode: 0o600 });
        renameSync(temp, this.file);
      } catch (error) {
        console.warn('[history] could not persist file:', error?.message || error);
      }
    });
    return this.persistChain;
  }

  snapshot() {
    return {
      searches: this.data.searches.map(item => ({ ...item })),
      played: this.data.played.map(item => ({ ...item, artists: [...item.artists] }))
    };
  }

  async addSearch(query, source = 'youtube') {
    const clean = String(query ?? '').normalize('NFC').trim().replace(/\s+/gu, ' ').slice(0, 240);
    if (clean.length < 2) return this.snapshot();
    const selectedSource = source === 'soundcloud' ? 'soundcloud' : 'youtube';
    const key = `${clean.toLocaleLowerCase('vi')}|${selectedSource}`;
    const first = this.data.searches[0];
    if (first && `${first.query.toLocaleLowerCase('vi')}|${first.source}` === key && Date.now() - first.at < 5000) {
      first.at = Date.now();
      await this._persist();
      return this.snapshot();
    }
    this.data.searches = [
      { query: clean, source: selectedSource, at: Date.now() },
      ...this.data.searches.filter(item => `${item.query.toLocaleLowerCase('vi')}|${item.source}` !== key)
    ].slice(0, MAX_SEARCHES);
    await this._persist();
    return this.snapshot();
  }

  async addPlayed(track) {
    const normalized = normalizePlayedTrack(track);
    if (!normalized) return this.snapshot();
    const now = Date.now();
    const existingIndex = this.data.played.findIndex(item => item.uri === normalized.uri);
    if (existingIndex === 0 && now - (this.data.played[0].playedAt || 0) < 1500) {
      return this.snapshot();
    }
    const previous = existingIndex >= 0 ? this.data.played[existingIndex] : null;
    const entry = {
      ...normalized,
      playedAt: now,
      plays: Math.min(999, (previous?.plays || 0) + 1)
    };
    this.data.played = [
      entry,
      ...this.data.played.filter(item => item.uri !== normalized.uri)
    ].slice(0, MAX_PLAYED);
    await this._persist();
    return this.snapshot();
  }

  async clearPlayed() {
    this.data.played = [];
    await this._persist();
    return this.snapshot();
  }

  async clearSearches() {
    this.data.searches = [];
    await this._persist();
    return this.snapshot();
  }
}
