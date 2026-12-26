import { chmodSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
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
    this.sessionClient = null;
    this.credentials = this._loadCredentials();
    this.authPending = null;
    this.authError = null;
    this.authStarting = false;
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

  async client() {
    if (!this.session) {
      this.session = (async () => {
        const { Innertube } = await import('youtubei.js');
        const timedFetch = (input, init = {}) => {
          const deadline = AbortSignal.timeout(this.config.timeout);
          const signal = init.signal ?? (input instanceof Request ? input.signal : undefined);
          return fetch(input, { ...init, signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
        };
        const yt = await Innertube.create({
          lang: this.config.lang, location: this.config.region,
          retrieve_player: false, generate_session_locally: true, fetch: timedFetch
        });
        this._wireSession(yt);
        this.sessionClient = yt;
        if (this.credentials) {
          try {
            await yt.session.signIn(this.credentials);
          } catch {
            this.authError = 'Phiên Gmail đã hết hạn. Vui lòng kết nối lại.';
            this.credentials = null;
            this._clearCredentials();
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

  async recommendations(limitPerSection = 25) {
    try {
      const yt = await this.client();
      const signedIn = Boolean(yt.session.logged_in);
      const buckets = { personal: [], interest: [], explore: [], home: [] };
      const seenTitles = new Set();
      const tasks = [];
      if (signedIn) tasks.push({ source: 'personal', promise: yt.music.getHomeFeed() });
      tasks.push({ source: 'explore', promise: yt.music.getExplore() });
      if (!signedIn) tasks.push({ source: 'home', promise: yt.music.getHomeFeed() });
      for (const topic of INTEREST_TOPICS) {
        const queries = [topic.query, topic.secondaryQuery].filter(Boolean);
        tasks.push({
          source: 'interest',
          topic,
          promise: Promise.allSettled(queries.map(query => yt.music.search(query, { type: 'song' })))
        });
      }
      const settled = await Promise.allSettled(tasks.map(task => task.promise));
      const addFromResult = (result, source) => {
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
      settled.forEach((entry, index) => {
        if (entry.status !== 'fulfilled') return;
        const task = tasks[index];
        if (task.source === 'interest') {
          const merged = [];
          const seenIds = new Set();
          for (const result of Array.isArray(entry.value) ? entry.value : [entry.value]) {
            if (!result || result.status !== 'fulfilled') continue;
            for (const item of normalizeMusicResults(result.value, limitPerSection)) {
              if (seenIds.has(item.id)) continue;
              seenIds.add(item.id);
              merged.push(item);
              if (merged.length >= limitPerSection) break;
            }
            if (merged.length >= limitPerSection) break;
          }
          const items = merged;
          if (items.length === 0) return;
          const key = task.topic.title.toLocaleLowerCase('vi');
          if (seenTitles.has(key)) return;
          seenTitles.add(key);
          buckets.interest.push({
            id: `interest-${task.topic.id}`,
            title: task.topic.title,
            source: 'interest',
            description: task.topic.description,
            query: task.topic.query,
            items
          });
        } else {
          addFromResult(entry.value, task.source);
        }
      });
      const sections = signedIn
        ? [...buckets.personal, ...buckets.interest, ...buckets.explore]
        : [...buckets.interest, ...buckets.explore, ...buckets.home];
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
