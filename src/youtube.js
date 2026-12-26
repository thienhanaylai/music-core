import { chmodSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { AppError } from './errors.js';

const videoIdPattern = /^[A-Za-z0-9_-]{11}$/;
const textOf = value => typeof value === 'string' ? value : value?.text ?? value?.toString?.() ?? '';

export const INTEREST_TOPICS = [
  { id: 'lofi', title: 'Lofi chill', query: 'lofi chill', secondaryQuery: 'lofi chill mix', description: 'Nhạc lofi thư giãn, tập trung & ngủ ngon' },
  { id: 'taynguyensound', title: 'Tây Nguyên Sound', query: 'Tây Nguyên Sound', secondaryQuery: 'TaynguyenSound', description: 'Chất nhạc đường phố Tây Nguyên Sound' },
  { id: 'bancotaima', title: 'Bạn Có Tài Mà', query: 'Bạn Có Tài Mà', secondaryQuery: 'Bạn Có Tài Mà BCTM', description: 'BCTM và những bản hit quen tai' },
  { id: 'theweeknd', title: 'The Weeknd', query: 'The Weeknd', secondaryQuery: 'The Weeknd hits', description: 'Những bản hit của The Weeknd' },
  { id: 'usuk', title: 'US-UK', query: 'US UK hits', secondaryQuery: 'US UK hits playlist', description: 'Nhạc Âu Mỹ thịnh hành' },
  { id: 'tiktok', title: 'TikTok', query: 'TikTok viral songs', secondaryQuery: 'nhạc TikTok', description: 'Nhạc viral TikTok đang hot' }
];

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
      durationSeconds: durationSecondsOf(item.duration),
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

export function normalizeSearchContinuation(result, limit) {
  const rawItems = result?.contents?.contents;
  if (!Array.isArray(rawItems)) return [];
  return normalizeMusicResults({ contents: [{ contents: rawItems }] }, limit);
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

const HTML_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7'
};

function describeError(error) {
  const name = error?.name || 'Error';
  const message = String(error?.message || error || 'unknown error').replace(/\s+/g, ' ').slice(0, 220);
  return `${name}: ${message}`;
}

function isTimeoutError(error) {
  return error?.name === 'TimeoutError' || error?.name === 'AbortError'
    || error?.cause?.name === 'TimeoutError' || error?.cause?.name === 'AbortError';
}

function isForbiddenError(error) {
  const message = String(error?.message || error || '');
  return /status code 403|\b403\b|forbidden/i.test(message);
}

function initialDataFromHtml(html) {
  const marker = 'ytInitialData = ';
  const markerIndex = html.indexOf(marker);
  if (markerIndex >= 0) {
    const start = markerIndex + marker.length;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < html.length; index++) {
      const char = html[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
      } else if (char === '"') {
        inString = true;
      } else if (char === '{') {
        depth++;
      } else if (char === '}') {
        depth--;
        if (depth === 0) {
          try { return JSON.parse(html.slice(start, index + 1)); }
          catch { return null; }
        }
      }
    }
    return null;
  }
  const match = html.match(/ytInitialData"?\s*:\s*(\{[\s\S]*?\})\s*,\s*"ytInitialPlayerResponse"/);
  if (!match) return null;
  try { return JSON.parse(match[1]); } catch { return null; }
}

export function normalizeHtmlSearchResults(html, limit = 15) {
  const data = initialDataFromHtml(String(html || ''));
  if (!data) return [];
  const results = [];
  const seen = new Set();
  const stack = [data];
  let visited = 0;
  while (stack.length > 0 && results.length < limit && visited < 100000) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (let index = node.length - 1; index >= 0; index--) stack.push(node[index]);
      continue;
    }
    visited++;
    const video = node.videoRenderer;
    if (video && typeof video === 'object') {
      const id = video.videoId;
      const title = (video.title?.runs ?? []).map(part => part?.text ?? '').join('') || video.title?.simpleText || '';
      if (videoIdPattern.test(id ?? '') && title.trim() && !seen.has(id)) {
        seen.add(id);
        const thumbnails = video.thumbnail?.thumbnails;
        const thumbUrl = Array.isArray(thumbnails)
          ? [...thumbnails].reverse().find(t => typeof t?.url === 'string' && t.url.startsWith('https://'))?.url
          : null;
        const artist = video.ownerText?.runs?.[0]?.text
          || video.longBylineText?.runs?.[0]?.text
          || video.shortBylineText?.runs?.[0]?.text
          || video.ownerText?.simpleText
          || null;
        const lengthText = video.lengthText?.simpleText || video.lengthText?.runs?.map(part => part?.text ?? '').join('') || '';
        results.push({
          source: 'youtube',
          id,
          title: title.trim().slice(0, 500),
          artists: artist ? [String(artist).slice(0, 200)] : [],
          album: null,
          durationSeconds: durationSecondsOf(lengthText),
          thumbnail: thumbUrl || `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
          url: 'https://www.youtube.com/watch?v=' + id,
          playback: 'youtube'
        });
      }
    }
    const values = Object.values(node);
    for (let index = values.length - 1; index >= 0; index--) {
      const value = values[index];
      if (value && typeof value === 'object') stack.push(value);
    }
  }
  return results;
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

export class YoutubeMetadataProvider {
  constructor(config) {
    this.config = config;
    this.session = null;
    this.sessionClient = null;
    this.publicSession = null;
    this.credentials = this._loadCredentials();
    this.authPending = null;
    this.authError = null;
    this.authStarting = false;
    this.searchBlockedUntil = 0;
    this.htmlSearchCache = new Map();
    this.topicHtmlCache = new Map();
    this.searchSessions = new Map();
  }

  _pruneSearchSessions() {
    const now = Date.now();
    for (const [token, session] of this.searchSessions) {
      if (session.expires <= now) this.searchSessions.delete(token);
    }
    while (this.searchSessions.size > 250) {
      this.searchSessions.delete(this.searchSessions.keys().next().value);
    }
  }

  _createSearchSession(query, source, seenIds) {
    this._pruneSearchSessions();
    const token = randomUUID();
    this.searchSessions.set(token, {
      queryKey: query.toLocaleLowerCase('vi'),
      source,
      seenIds,
      expires: Date.now() + 30 * 60 * 1000
    });
    return token;
  }

  _loadCredentials() {
    const file = this.config.authFile;
    if (!file) return null;
    try {
      const data = JSON.parse(readFileSync(file, 'utf8'));
      if (data && data.access_token && data.refresh_token && data.expiry_date) return data;
    } catch {
      /* missing or invalid auth file */
    }
    return null;
  }

  _saveCredentials(credentials) {
    this.credentials = credentials;
    const file = this.config.authFile;
    if (!file) return;
    try {
      mkdirSync(path.dirname(file), { recursive: true });
      const temp = `${file}.tmp`;
      writeFileSync(temp, JSON.stringify(credentials), { mode: 0o600 });
      renameSync(temp, file);
      chmodSync(file, 0o600);
    } catch (error) {
      console.error('Failed to persist YouTube auth file:', error?.message || error);
    }
  }

  _clearCredentials() {
    const file = this.config.authFile;
    if (!file) return;
    try {
      unlinkSync(file);
    } catch {
      /* file may not exist */
    }
  }

  _wireSession(yt) {
    yt.session.on('auth-pending', data => {
      if (this.sessionClient !== yt) return;
      this.authPending = {
        verificationUrl: data?.verification_url || 'https://www.google.com/device',
        userCode: data?.user_code || '',
        expiresIn: Number(data?.expires_in) || 1800,
        interval: Number(data?.interval) || 5,
        startedAt: Date.now()
      };
      this.authError = null;
    });
    yt.session.on('auth', data => {
      if (this.sessionClient !== yt) return;
      if (data?.credentials) this._saveCredentials(data.credentials);
      this.authPending = null;
      this.authError = null;
      this.authStarting = false;
    });
    yt.session.on('auth-error', error => {
      if (this.sessionClient !== yt) return;
      this.authPending = null;
      this.authError = error?.message || 'Đăng nhập Gmail thất bại.';
      this.authStarting = false;
    });
    yt.session.on('update-credentials', data => {
      if (this.sessionClient !== yt) return;
      if (data?.credentials) this._saveCredentials(data.credentials);
    });
  }

  _timedFetch() {
    return (input, init = {}) => {
      const deadline = AbortSignal.timeout(this.config.timeout);
      const signal = init.signal ?? (input instanceof Request ? input.signal : undefined);
      return fetch(input, { ...init, signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
    };
  }

  async _createInnertube() {
    const { Innertube } = await import('youtubei.js');
    return Innertube.create({
      lang: this.config.lang, location: this.config.region,
      retrieve_player: false, generate_session_locally: true, fetch: this._timedFetch()
    });
  }

  async client() {
    if (!this.session) {
      this.session = (async () => {
        const yt = await this._createInnertube();
        this._wireSession(yt);
        this.sessionClient = yt;
        if (this.credentials) {
          try {
            await yt.session.signIn(this.credentials);
          } catch (error) {
            // Keep the saved token file so a transient network failure can retry after restart.
            // Clearing it here forced users to reconnect Gmail after every brief outage.
            console.warn('[youtube] saved Gmail session could not be restored:', describeError(error));
            this.authError = 'Không thể khôi phục phiên Gmail đã lưu. Vui lòng kết nối lại nếu lỗi kéo dài.';
            this.credentials = null;
          }
        }
        return yt;
      })().catch(error => {
        this.session = null;
        this.sessionClient = null;
        throw error;
      });
    }
    return this.session;
  }

  async publicClient() {
    if (!this.publicSession) {
      this.publicSession = this._createInnertube().catch(error => {
        this.publicSession = null;
        throw error;
      });
    }
    return this.publicSession;
  }

  isAuthenticated() {
    return Boolean(this.credentials || this.sessionClient?.session?.logged_in);
  }

  cacheKeySuffix() {
    return this.isAuthenticated() ? 'auth' : 'anon';
  }

  authStatus() {
    const connected = this.isAuthenticated();
    return {
      connected,
      pending: this.authPending?.userCode ? this.authPending : null,
      error: this.authError
    };
  }

  async startDeviceAuth() {
    const yt = await this.client();
    if (this.credentials || yt.session.logged_in) return this.authStatus();
    if (this.authPending?.userCode || this.authStarting) return this.authStatus();
    this.authStarting = true;
    this.authError = null;
    Promise.resolve(yt.session.signIn()).catch(error => {
      if (this.sessionClient !== yt) return;
      this.authError = error?.message || 'Không thể bắt đầu đăng nhập Gmail.';
      this.authPending = null;
      this.authStarting = false;
    });
    const startedAt = Date.now();
    while (Date.now() - startedAt < 12000) {
      if (this.authPending?.userCode) {
        this.authStarting = false;
        return this.authStatus();
      }
      if (this.authError) {
        this.authStarting = false;
        throw new AppError(502, 'YOUTUBE_AUTH_FAILED', this.authError);
      }
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    this.authStarting = false;
    throw new AppError(504, 'YOUTUBE_AUTH_TIMEOUT', 'Không lấy được mã đăng nhập Google kịp thời.');
  }

  async logout() {
    const yt = this.sessionClient;
    this.credentials = null;
    this.authPending = null;
    this.authError = null;
    this.authStarting = false;
    this._clearCredentials();
    if (yt) {
      try {
        if (yt.session.logged_in) await yt.session.signOut();
      } catch {
        /* ignore revoke errors */
      }
    }
    this.session = null;
    this.sessionClient = null;
    return this.authStatus();
  }

  _isSearchBlocked() {
    return Date.now() < this.searchBlockedUntil;
  }

  _handleSearchFailure(error, context) {
    const wasBlocked = this._isSearchBlocked();
    if (isForbiddenError(error)) {
      this.searchBlockedUntil = Date.now() + 30 * 60 * 1000;
      if (!wasBlocked) {
        console.warn(`[youtube] ${context} search returned 403 from YouTube; using HTML fallback for 30 minutes`);
      }
    } else if (isTimeoutError(error)) {
      this.searchBlockedUntil = Date.now() + 10 * 60 * 1000;
      if (!wasBlocked) {
        console.warn(`[youtube] ${context} search timed out; using HTML fallback for 10 minutes`);
      }
    } else {
      console.warn(`[youtube] ${context} search failed:`, describeError(error));
    }
  }

  async _htmlSearch(query, limit = 25) {
    const key = `${String(query).toLocaleLowerCase('vi')}|${limit}`;
    const cached = this.htmlSearchCache.get(key);
    if (cached && cached.expires > Date.now()) return [...cached.items];
    const url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query);
    const response = await fetch(url, {
      headers: HTML_HEADERS,
      signal: AbortSignal.timeout(Math.max(Number(this.config.timeout) || 4000, 9000))
    });
    if (!response.ok) {
      throw new Error(`YouTube HTML search failed with status code ${response.status}`);
    }
    const html = await response.text();
    if (/We're sorry\.\.\.|Sorry\.\.\./.test(html) && !html.includes('ytInitialData')) {
      throw new Error('YouTube HTML search returned an abuse block page');
    }
    const items = normalizeHtmlSearchResults(html, limit);
    if (items.length > 0) {
      if (this.htmlSearchCache.size > 120) this.htmlSearchCache.clear();
      this.htmlSearchCache.set(key, { items, expires: Date.now() + 10 * 60 * 1000 });
    }
    return items;
  }

  async _htmlTopicItems(topic, limit) {
    const key = `${topic.id}:${limit}`;
    const cached = this.topicHtmlCache.get(key);
    if (cached && cached.expires > Date.now()) return [...cached.items];
    const merged = [];
    const seen = new Set();
    const queries = [topic.query, topic.secondaryQuery].filter(Boolean);
    for (const query of queries) {
      const items = await this._htmlSearch(query, limit);
      for (const item of items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        merged.push(item);
        if (merged.length >= limit) break;
      }
      if (merged.length >= limit) break;
    }
    if (merged.length > 0) {
      if (this.topicHtmlCache.size > 40) this.topicHtmlCache.clear();
      this.topicHtmlCache.set(key, { items: merged, expires: Date.now() + 60 * 60 * 1000 });
    }
    return merged;
  }

  async search(query, limit) {
    const page = await this.searchPage(query, limit, null);
    return page.items;
  }

  async searchPage(query, limit = 20, cursor = null) {
    if (cursor) return this._searchContinuation(query, limit, cursor);
    let lastError = null;
    if (!this._isSearchBlocked()) {
      try {
        const yt = await this.client();
        const result = await yt.music.search(query, { type: 'song' });
        const items = normalizeMusicResults(result, limit);
        if (items.length > 0) {
          let nextCursor = null;
          let hasMore = false;
          if (result?.has_continuation) {
            const seenIds = new Set(items.map(item => item.id));
            nextCursor = this._createSearchSession(query, result, seenIds);
            hasMore = true;
          }
          return { items, nextCursor, hasMore };
        }
      } catch (error) {
        lastError = error;
        this._handleSearchFailure(error, 'Innertube');
      }
    }
    try {
      const items = await this._htmlSearch(query, limit);
      if (items.length > 0) return { items, nextCursor: null, hasMore: false };
    } catch (error) {
      lastError = lastError || error;
      console.warn('[youtube] HTML search fallback failed:', describeError(error));
    }
    if (isTimeoutError(lastError)) {
      throw new AppError(504, 'YOUTUBE_TIMEOUT', 'YouTube search timed out');
    }
    throw lastError || new AppError(502, 'YOUTUBE_UNAVAILABLE', 'YouTube metadata search is unavailable');
  }

  async _searchContinuation(query, limit, cursor) {
    const session = this.searchSessions.get(cursor);
    if (!session || session.expires <= Date.now()) {
      if (session) this.searchSessions.delete(cursor);
      throw new AppError(400, 'BAD_CURSOR', 'Phiên tìm kiếm đã hết hạn. Hãy tìm lại từ đầu.');
    }
    if (session.queryKey !== query.toLocaleLowerCase('vi')) {
      throw new AppError(400, 'BAD_CURSOR', 'Con trỏ tìm kiếm không khớp với từ khoá.');
    }
    this.searchSessions.delete(cursor);
    try {
      const continuation = await session.source.getContinuation();
      const fresh = [];
      for (const item of normalizeSearchContinuation(continuation, 25)) {
        if (session.seenIds.has(item.id)) continue;
        session.seenIds.add(item.id);
        fresh.push(item);
        if (fresh.length >= limit) break;
      }
      if (fresh.length === 0) return { items: [], nextCursor: null, hasMore: false };
      let nextCursor = null;
      let hasMore = false;
      if (continuation?.has_continuation) {
        nextCursor = this._createSearchSession(query, continuation, session.seenIds);
        hasMore = true;
      }
      return { items: fresh, nextCursor, hasMore };
    } catch (error) {
      this._handleSearchFailure(error, 'Innertube continuation');
      try {
        const fallback = await this._htmlSearch(query, 25);
        const fresh = fallback.filter(item => !session.seenIds.has(item.id)).slice(0, limit);
        return { items: fresh, nextCursor: null, hasMore: false };
      } catch {
        if (isTimeoutError(error)) {
          throw new AppError(504, 'YOUTUBE_TIMEOUT', 'Tải thêm kết quả tìm kiếm bị quá thời gian.');
        }
        throw new AppError(502, 'YOUTUBE_UNAVAILABLE', 'Không tải thêm được kết quả tìm kiếm.');
      }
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

  async recommendations(limitPerSection = 25) {
    const buckets = { personal: [], interest: [], explore: [], home: [] };
    const seenTitles = new Set();
    const failures = [];
    let signedIn = false;

    const addFeedSections = (result, source) => {
      for (const shelf of result?.sections ?? []) {
        const title = String(shelf?.header?.title?.toString?.() ?? shelf?.title?.toString?.() ?? '').trim();
        const items = normalizeFeedShelf(shelf?.contents, limitPerSection);
        if (!title || items.length === 0) continue;
        const key = title.toLocaleLowerCase('vi');
        if (seenTitles.has(key)) continue;
        seenTitles.add(key);
        buckets[source].push({
          id: `${source}-${buckets[source].length + 1}`,
          title: title.slice(0, 120),
          source,
          items
        });
      }
    };

    const collectFeeds = async (yt, sources) => {
      const tasks = sources.map(source => ({
        source,
        promise: Promise.resolve().then(() => (source === 'explore' ? yt.music.getExplore() : yt.music.getHomeFeed()))
      }));
      const settled = await Promise.allSettled(tasks.map(task => task.promise));
      settled.forEach((entry, index) => {
        const task = tasks[index];
        if (entry.status === 'fulfilled') {
          addFeedSections(entry.value, task.source);
        } else {
          failures.push(entry.reason);
          console.warn(`[youtube] ${task.source} feed failed: ${describeError(entry.reason)}`);
        }
      });
    };

    // Taste shelves are fetched from YouTube's public search page when the InnerTube
    // search endpoint is rate-limited/blocked (HTTP 403), without hammering that API.
    const topicsPromise = mapLimit(INTEREST_TOPICS, 6, async topic => {
      try {
        const items = await this._htmlTopicItems(topic, limitPerSection);
        return { topic, items };
      } catch (error) {
        failures.push(error);
        console.warn(`[youtube] topic ${topic.id} failed: ${describeError(error)}`);
        return { topic, items: [] };
      }
    });

    let primary = null;
    try {
      primary = await this.client();
      signedIn = Boolean(primary.session?.logged_in);
      await collectFeeds(primary, signedIn ? ['personal', 'explore'] : ['explore', 'home']);
    } catch (error) {
      failures.push(error);
      console.warn(`[youtube] recommendation client failed: ${describeError(error)}`);
    }

    // If the signed-in Music home feed fails, fall back to the public explore/home feeds
    // instead of failing the whole recommendations request.
    if (signedIn && buckets.personal.length === 0 && buckets.explore.length === 0) {
      try {
        const anonymous = await this.publicClient();
        await collectFeeds(anonymous, ['explore', 'home']);
      } catch (error) {
        failures.push(error);
        console.warn(`[youtube] anonymous feed fallback failed: ${describeError(error)}`);
      }
    } else if (!primary) {
      try {
        const anonymous = await this.publicClient();
        await collectFeeds(anonymous, ['explore', 'home']);
      } catch (error) {
        failures.push(error);
        console.warn(`[youtube] anonymous client failed: ${describeError(error)}`);
      }
    }

    const topicResults = await topicsPromise;
    for (const { topic, items } of topicResults) {
      if (items.length === 0) continue;
      const key = topic.title.toLocaleLowerCase('vi');
      if (seenTitles.has(key)) continue;
      seenTitles.add(key);
      buckets.interest.push({
        id: `interest-${topic.id}`,
        title: topic.title,
        source: 'interest',
        description: topic.description,
        query: topic.query,
        items
      });
    }

    const sections = signedIn && buckets.personal.length > 0
      ? [...buckets.personal, ...buckets.interest, ...buckets.explore, ...buckets.home]
      : [...buckets.interest, ...buckets.explore, ...buckets.home];

    if (sections.length === 0) {
      console.warn('[youtube] all recommendation sources failed: ' + failures.map(describeError).join(' | '));
      if (failures.some(isTimeoutError)) {
        throw new AppError(504, 'YOUTUBE_TIMEOUT', 'YouTube recommendations timed out');
      }
      if (failures[0] instanceof AppError) throw failures[0];
      throw new AppError(502, 'YOUTUBE_UNAVAILABLE', 'YouTube recommendations are unavailable');
    }
    return sections;
  }
}
