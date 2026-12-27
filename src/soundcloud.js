import { randomUUID } from 'node:crypto';
import { AppError } from './errors.js';

const API_HOST = 'api-v2.soundcloud.com';
const HTML_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7'
};
const CLIENT_ID_TTL = 60 * 60 * 1000;

function describeError(error) {
  return `${error?.name || 'Error'}: ${String(error?.message || error || 'unknown').replace(/\s+/g, ' ').slice(0, 180)}`;
}

export function soundCloudUri(permalinkUrl) {
  return 'soundcloud:track:' + Buffer.from(permalinkUrl, 'utf8').toString('base64url');
}

export function normalizeSoundCloudTrack(track) {
  if (!track || typeof track !== 'object') return null;
  if (track.streamable === false) return null;
  if (track.policy === 'SNIP' || track.access === 'blocked') return null;
  const id = track.id;
  const title = String(track.title ?? '').trim();
  const permalink = typeof track.permalink_url === 'string' && track.permalink_url.startsWith('https://soundcloud.com/')
    ? track.permalink_url
    : null;
  if ((typeof id !== 'number' && typeof id !== 'string') || !title || !permalink) return null;
  const artwork = typeof track.artwork_url === 'string' && track.artwork_url.startsWith('https://')
    ? track.artwork_url.replace(/-large\.(jpg|png)(\?.*)?$/i, '-t500x500.$1$2')
    : null;
  const artist = String(track.user?.username || track.user?.full_name || 'SoundCloud').trim().slice(0, 200);
  return {
    source: 'soundcloud',
    id: String(id),
    uri: soundCloudUri(permalink),
    title: title.slice(0, 500),
    artists: artist ? [artist] : [],
    album: null,
    durationSeconds: Number.isFinite(track.duration) && track.duration > 0 ? Math.round(track.duration / 1000) : null,
    thumbnail: artwork,
    url: permalink,
    playback: 'soundcloud'
  };
}

export class SoundCloudProvider {
  constructor(config) {
    this.config = config;
    this.clientId = null;
    this.clientIdExpires = 0;
    this.clientIdPromise = null;
    this.sessions = new Map();
  }

  async _getClientId() {
    if (this.clientId && Date.now() < this.clientIdExpires) return this.clientId;
    if (this.clientIdPromise) return this.clientIdPromise;
    this.clientIdPromise = (async () => {
      const timeout = Math.max(Number(this.config.timeout) || 4000, 10000);
      const home = await fetch('https://soundcloud.com/', { headers: HTML_HEADERS, signal: AbortSignal.timeout(timeout) });
      if (!home.ok) throw new Error(`SoundCloud home returned ${home.status}`);
      const html = await home.text();
      const scripts = [...new Set(
        [...html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"'\s]+\.js/g)].map(match => match[0])
      )].reverse();
      for (const source of scripts) {
        try {
          const response = await fetch(source, { headers: HTML_HEADERS, signal: AbortSignal.timeout(timeout) });
          if (!response.ok) continue;
          const script = await response.text();
          const match = script.match(/client_id\s*[:=]\s*["']([A-Za-z0-9_-]{20,64})["']/)
            || script.match(/client_id=([A-Za-z0-9_-]{20,64})/);
          if (match) {
            this.clientId = match[1];
            this.clientIdExpires = Date.now() + CLIENT_ID_TTL;
            return this.clientId;
          }
        } catch {
          /* try next asset script */
        }
      }
      throw new Error('SoundCloud client_id not found in page assets');
    })().catch(error => {
      this.clientId = null;
      throw error;
    }).finally(() => {
      this.clientIdPromise = null;
    });
    return this.clientIdPromise;
  }

  _pruneSessions() {
    const now = Date.now();
    for (const [token, session] of this.sessions) {
      if (session.expires <= now) this.sessions.delete(token);
    }
    while (this.sessions.size > 250) {
      this.sessions.delete(this.sessions.keys().next().value);
    }
  }

  _createSession(query, nextHref) {
    this._pruneSessions();
    const token = randomUUID();
    this.sessions.set(token, {
      queryKey: query.toLocaleLowerCase('vi'),
      nextHref,
      expires: Date.now() + 30 * 60 * 1000
    });
    return token;
  }

  async searchPage(query, limit = 20, cursor = null) {
    let url;
    let clientId;
    try {
      clientId = await this._getClientId();
    } catch (error) {
      console.warn('[soundcloud] client id error:', describeError(error));
      throw new AppError(502, 'SOUNDCLOUD_UNAVAILABLE', 'SoundCloud search is unavailable');
    }
    if (cursor) {
      const session = this.sessions.get(cursor);
      if (!session || session.expires <= Date.now()) {
        if (session) this.sessions.delete(cursor);
        throw new AppError(400, 'BAD_CURSOR', 'Phiên tìm kiếm SoundCloud đã hết hạn. Hãy tìm lại từ đầu.');
      }
      if (session.queryKey !== query.toLocaleLowerCase('vi')) {
        throw new AppError(400, 'BAD_CURSOR', 'Con trỏ tìm kiếm không khớp với từ khoá.');
      }
      this.sessions.delete(cursor);
      url = new URL(session.nextHref);
      if (url.hostname !== API_HOST || url.protocol !== 'https:') {
        throw new AppError(400, 'BAD_CURSOR', 'Con trỏ tìm kiếm SoundCloud không hợp lệ.');
      }
      if (!url.searchParams.has('client_id')) url.searchParams.set('client_id', clientId);
    } else {
      url = new URL(`https://${API_HOST}/search/tracks`);
      url.searchParams.set('q', query);
      url.searchParams.set('limit', String(Math.min(limit, 50)));
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('linked_partitioning', '1');
    }
    let response;
    try {
      response = await fetch(url, {
        headers: { ...HTML_HEADERS, Accept: 'application/json' },
        signal: AbortSignal.timeout(Math.max(Number(this.config.timeout) || 4000, 9000))
      });
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new AppError(504, 'SOUNDCLOUD_TIMEOUT', 'SoundCloud search timed out');
      }
      throw new AppError(502, 'SOUNDCLOUD_UNAVAILABLE', 'SoundCloud search is unavailable');
    }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) this.clientId = null;
      console.warn(`[soundcloud] search failed with status ${response.status}`);
      throw new AppError(502, 'SOUNDCLOUD_UNAVAILABLE', 'SoundCloud search is unavailable');
    }
    let data;
    try { data = await response.json(); }
    catch { throw new AppError(502, 'SOUNDCLOUD_UNAVAILABLE', 'SoundCloud search returned invalid data'); }
    const seen = new Set();
    const items = [];
    for (const raw of Array.isArray(data?.collection) ? data.collection : []) {
      const item = normalizeSoundCloudTrack(raw);
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
      if (items.length >= limit) break;
    }
    let nextCursor = null;
    let hasMore = false;
    if (items.length > 0 && typeof data?.next_href === 'string') {
      try {
        const nextUrl = new URL(data.next_href);
        if (nextUrl.protocol === 'https:' && nextUrl.hostname === API_HOST) {
          nextCursor = this._createSession(query, nextUrl.toString());
          hasMore = true;
        }
      } catch {
        /* invalid next href means no more pages */
      }
    }
    return { items, nextCursor, hasMore };
  }

  async resolveUrl(permalinkUrl) {
    let clientId;
    try {
      clientId = await this._getClientId();
    } catch (error) {
      console.warn('[soundcloud] client id error:', describeError(error));
      throw new AppError(502, 'SOUNDCLOUD_UNAVAILABLE', 'SoundCloud search is unavailable');
    }
    const url = new URL(`https://${API_HOST}/resolve`);
    url.searchParams.set('url', permalinkUrl);
    url.searchParams.set('client_id', clientId);
    let response;
    try {
      response = await fetch(url, {
        headers: { ...HTML_HEADERS, Accept: 'application/json' },
        signal: AbortSignal.timeout(Math.max(Number(this.config.timeout) || 4000, 9000))
      });
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new AppError(504, 'SOUNDCLOUD_TIMEOUT', 'SoundCloud resolve timed out');
      }
      throw new AppError(502, 'SOUNDCLOUD_UNAVAILABLE', 'SoundCloud search is unavailable');
    }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) this.clientId = null;
      if (response.status === 404) {
        throw new AppError(404, 'SOUNDCLOUD_TRACK_NOT_FOUND', 'Không tìm thấy bài hát SoundCloud từ link này.');
      }
      throw new AppError(502, 'SOUNDCLOUD_UNAVAILABLE', 'Không tải được bài hát SoundCloud từ link này.');
    }
    let data;
    try { data = await response.json(); }
    catch { throw new AppError(502, 'SOUNDCLOUD_UNAVAILABLE', 'SoundCloud resolve returned invalid data'); }
    if (data?.kind && data.kind !== 'track') {
      throw new AppError(400, 'UNSUPPORTED_SOUNDCLOUD_URL', 'Hiện chỉ hỗ trợ link bài hát lẻ trên SoundCloud.');
    }
    const item = normalizeSoundCloudTrack(data);
    if (!item) throw new AppError(404, 'SOUNDCLOUD_TRACK_NOT_FOUND', 'Bài hát SoundCloud không khả dụng hoặc không thể phát.');
    return item;
  }

  async search(query, limit = 20) {
    return this.searchPage(query, limit, null);
  }
}
