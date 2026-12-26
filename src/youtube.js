import { AppError } from './errors.js';

const videoIdPattern = /^[A-Za-z0-9_-]{11}$/;
const textOf = value => typeof value === 'string' ? value : value?.text ?? value?.toString?.() ?? '';

export function normalizeMusicResults(result, limit) {
  const candidates = [];
  const add = item => {
    if (!item || !['song', 'video'].includes(item.item_type)) return;
    if (!videoIdPattern.test(item.id ?? '') || typeof item.title !== 'string') return;
    candidates.push({
      source: 'youtube',
      id: item.id,
      title: item.title.slice(0, 500),
      artists: Array.isArray(item.artists) ? item.artists.slice(0, 10).map(a => String(a.name ?? '').slice(0, 200)) : [],
      album: item.album?.name ?? null,
      durationSeconds: Number.isFinite(item.duration?.seconds) ? item.duration.seconds : null,
      thumbnail: (item.thumbnails ?? []).find(t => typeof t.url === 'string' && t.url.startsWith('https://'))?.url ?? null,
      url: 'https://www.youtube.com/watch?v=' + item.id,
      playback: 'youtube'
    });
  };
  for (const shelf of result.contents ?? []) {
    for (const item of shelf.contents ?? []) add(item);
  }
  // The SDK exposes typed shelves on unfiltered responses.
  for (const shelf of [result.songs, result.videos]) {
    for (const item of shelf?.contents ?? []) add(item);
  }
  const unique = new Map();
  for (const item of candidates) if (!unique.has(item.id)) unique.set(item.id, item);
  return [...unique.values()].slice(0, limit);
}

export function normalizeSuggestions(sections, limit) {
  const values = [];
  for (const section of sections ?? []) {
    for (const item of section.contents ?? []) {
      const suggestion = textOf(item.suggestion);
      if (typeof suggestion === 'string' && suggestion.trim() && suggestion !== '[object Object]') {
        values.push(suggestion.trim().slice(0, 160));
      }
    }
  }
  return [...new Set(values)].slice(0, limit);
}

export class YoutubeMetadataProvider {
  constructor(config) {
    this.config = config;
    this.session = null;
  }
  async client() {
    if (!this.session) {
      this.session = (async () => {
        const { Innertube } = await import('youtubei.js');
        const timedFetch = (input, init = {}) => {
          const deadline = AbortSignal.timeout(this.config.timeout);
          const signal = init.signal ?? (input instanceof Request ? input.signal : undefined);
          return fetch(input, { ...init, signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
        };
        return Innertube.create({
          lang: this.config.lang, location: this.config.region,
          retrieve_player: false, generate_session_locally: true, fetch: timedFetch
        });
      })().catch(error => { this.session = null; throw error; });
    }
    return this.session;
  }
  async search(query, limit) {
    try {
      const yt = await this.client();
      const result = await yt.music.search(query, { type: 'song' });
      return normalizeMusicResults(result, limit);
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError' || error?.cause?.name === 'TimeoutError' || error?.cause?.name === 'AbortError') {
        throw new AppError(504, 'YOUTUBE_TIMEOUT', 'YouTube search timed out');
      }
      throw error;
    }
  }
  async suggest(query, limit) {
    try {
      const yt = await this.client();
      return normalizeSuggestions(await yt.music.getSearchSuggestions(query), limit);
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError' || error?.cause?.name === 'TimeoutError' || error?.cause?.name === 'AbortError') {
        throw new AppError(504, 'YOUTUBE_TIMEOUT', 'YouTube suggestions timed out');
      }
      throw error;
    }
  }
}
