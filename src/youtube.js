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

function durationSecondsOf(duration) {
  if (!duration) return null;
  if (Number.isFinite(duration.seconds)) return duration.seconds;
  const text = typeof duration === 'string'
    ? duration
    : (typeof duration.text === 'string' ? duration.text : duration.toString?.() ?? '');
  if (!/^\d+(?::\d+){1,2}$/.test(text)) return null;
  const nums = text.split(':').map(Number);
  if (nums.length === 2) return nums[0] * 60 + nums[1];
  if (nums.length === 3) return nums[0] * 3600 + nums[1] * 60 + nums[2];
  return null;
}

function thumbnailOf(item, videoId) {
  const lists = [
    item.thumbnails,
    item.thumbnail?.contents,
    Array.isArray(item.thumbnail) ? item.thumbnail : null
  ];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    const hit = list.find(t => typeof t?.url === 'string' && t.url.startsWith('https://'));
    if (hit) return hit.url;
  }
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
}

function artistsOf(item) {
  if (Array.isArray(item.artists)) {
    return item.artists
      .slice(0, 10)
      .map(a => String(a?.name ?? a ?? '').slice(0, 200))
      .filter(Boolean);
  }
  if (item.author?.name) return [String(item.author.name).slice(0, 200)];
  if (typeof item.author === 'string' && item.author.trim()) return [item.author.trim().slice(0, 200)];
  return [];
}

export function normalizeFeedShelf(items, limit) {
  const results = [];
  const seen = new Set();
  for (const item of items ?? []) {
    if (!item || !['song', 'video'].includes(item.item_type)) continue;
    const id = item.id ?? item.video_id;
    if (!videoIdPattern.test(id ?? '')) continue;
    if (seen.has(id)) continue;
    const title = item.title?.toString?.() ?? item.title;
    if (typeof title !== 'string' || !title.trim()) continue;
    seen.add(id);
    results.push({
      source: 'youtube',
      id,
      title: title.slice(0, 500),
      artists: artistsOf(item),
      album: item.album?.name ?? (typeof item.album === 'string' ? item.album : null),
      durationSeconds: durationSecondsOf(item.duration),
      thumbnail: thumbnailOf(item, id),
      url: 'https://www.youtube.com/watch?v=' + id,
      playback: 'youtube'
    });
    if (results.length >= limit) break;
  }
  return results;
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
  async recommendations(limitPerSection = 12) {
    try {
      const yt = await this.client();
      const settled = await Promise.allSettled([yt.music.getExplore(), yt.music.getHomeFeed()]);
      const sections = [];
      const seenTitles = new Set();
      const addFromResult = (result, source) => {
        for (const shelf of result?.sections ?? []) {
          const title = String(shelf?.header?.title?.toString?.() ?? shelf?.title?.toString?.() ?? '').trim();
          const items = normalizeFeedShelf(shelf?.contents, limitPerSection);
          if (!title || items.length === 0) continue;
          const key = title.toLocaleLowerCase('vi');
          if (seenTitles.has(key)) continue;
          seenTitles.add(key);
          sections.push({
            id: `${source}-${sections.length + 1}`,
            title: title.slice(0, 120),
            source,
            items
          });
        }
      };
      const explore = settled[0];
      const home = settled[1];
      if (explore.status === 'fulfilled') addFromResult(explore.value, 'explore');
      if (home.status === 'fulfilled') addFromResult(home.value, 'home');
      if (sections.length === 0) {
        const failures = settled.filter(s => s.status === 'rejected').map(s => s.reason);
        const timeout = failures.find(e => e?.name === 'TimeoutError' || e?.name === 'AbortError' || e?.cause?.name === 'TimeoutError' || e?.cause?.name === 'AbortError');
        if (timeout) throw new AppError(504, 'YOUTUBE_TIMEOUT', 'YouTube recommendations timed out');
        throw failures[0] || new Error('No recommendation sections returned');
      }
      return sections;
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError' || error?.cause?.name === 'TimeoutError' || error?.cause?.name === 'AbortError') {
        throw new AppError(504, 'YOUTUBE_TIMEOUT', 'YouTube recommendations timed out');
      }
      throw error;
    }
  }
}
