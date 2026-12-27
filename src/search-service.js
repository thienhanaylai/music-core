import { LruTtl } from './cache.js';
import { AppError } from './errors.js';

export function normalizeQuery(raw) {
  if (typeof raw !== 'string') throw new AppError(400, 'BAD_QUERY', 'q must be a string');
  const query = raw.normalize('NFC').trim().replace(/\s+/gu, ' ');
  if ([...query].length < 2 || [...query].length > 120) {
    throw new AppError(400, 'BAD_QUERY', 'q must contain 2–120 characters');
  }
  return query;
}

export class SearchService {
  constructor(provider, config, options = {}) {
    this.provider = provider;
    this.config = config;
    this.upstreamCode = options.upstreamCode ?? 'YOUTUBE_UNAVAILABLE';
    this.upstreamMessage = options.upstreamMessage ?? 'YouTube metadata search is unavailable';
    this.cache = new LruTtl(config.maxEntries);
    this.inflight = new Map();
    this.stats = { hit: 0, miss: 0, coalesced: 0, errors: 0, busy: 0 };
  }
  async request(kind, raw, limit = 15) {
    if (!['search', 'suggest'].includes(kind)) throw new Error('Unknown search kind');
    const query = normalizeQuery(raw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 25) {
      throw new AppError(400, 'BAD_LIMIT', 'limit must be an integer from 1 to 25');
    }
    const key = JSON.stringify([kind, query.toLocaleLowerCase('vi'), limit]);
    const existing = this.cache.get(key);
    if (existing !== undefined) {
      this.stats.hit++;
      return { items: existing, cache: 'HIT' };
    }
    if (this.inflight.has(key)) {
      this.stats.coalesced++;
      return { items: await this.inflight.get(key), cache: 'COALESCED' };
    }
    if (this.inflight.size >= this.config.concurrency) {
      this.stats.busy++;
      throw new AppError(503, 'SEARCH_BUSY', 'Search is busy; retry shortly');
    }
    this.stats.miss++;
    const pending = Promise.resolve().then(async () => {
      const items = await this.provider[kind](query, limit);
      if (!Array.isArray(items)) throw new Error('Invalid provider response');
      this.cache.set(key, items, kind === 'search' ? this.config.searchTtl : this.config.suggestTtl);
      return items;
    }).catch(error => {
      this.stats.errors++;
      if (error instanceof AppError) throw error;
      throw new AppError(502, this.upstreamCode, this.upstreamMessage);
    }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, pending);
    return { items: await pending, cache: 'MISS' };
  }
  async requestPage(raw, limit = 15, cursor = null) {
    const query = normalizeQuery(raw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 25) {
      throw new AppError(400, 'BAD_LIMIT', 'limit must be an integer from 1 to 25');
    }
    const cleanCursor = typeof cursor === 'string' && cursor.trim() ? cursor.trim() : null;
    const key = JSON.stringify(['search', query.toLocaleLowerCase('vi'), limit, cleanCursor]);
    const existing = this.cache.get(key);
    if (existing !== undefined) {
      this.stats.hit++;
      return { ...existing, cache: 'HIT' };
    }
    if (this.inflight.has(key)) {
      this.stats.coalesced++;
      return { ...(await this.inflight.get(key)), cache: 'COALESCED' };
    }
    if (this.inflight.size >= this.config.concurrency) {
      this.stats.busy++;
      throw new AppError(503, 'SEARCH_BUSY', 'Search is busy; retry shortly');
    }
    this.stats.miss++;
    const pending = Promise.resolve().then(async () => {
      let page;
      if (typeof this.provider.searchPage === 'function') {
        page = await this.provider.searchPage(query, limit, cleanCursor);
      } else {
        if (cleanCursor) throw new AppError(400, 'BAD_CURSOR', 'Phân trang tìm kiếm không được hỗ trợ.');
        const items = await this.provider.search(query, limit);
        page = { items, nextCursor: null, hasMore: false };
      }
      if (!page || !Array.isArray(page.items)) throw new Error('Invalid provider response');
      const nextCursor = typeof page.nextCursor === 'string' && page.nextCursor ? page.nextCursor : null;
      const result = {
        items: page.items,
        nextCursor,
        hasMore: Boolean(page.hasMore && nextCursor)
      };
      this.cache.set(key, result, this.config.searchTtl);
      return result;
    }).catch(error => {
      this.stats.errors++;
      if (error instanceof AppError) throw error;
      throw new AppError(502, this.upstreamCode, this.upstreamMessage);
    }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, pending);
    return { ...(await pending), cache: 'MISS' };
  }
  async recommendations(cursor = null) {
    const suffix = typeof this.provider.cacheKeySuffix === 'function' ? this.provider.cacheKeySuffix() : 'anon';
    const cleanCursor = typeof cursor === 'string' && cursor.trim() ? cursor.trim() : null;
    const key = `__recommendations__:${suffix}:${cleanCursor || 'first'}`;
    const existing = this.cache.get(key);
    if (existing !== undefined) {
      this.stats.hit++;
      if (Array.isArray(existing)) return { sections: existing, nextCursor: null, cache: 'HIT' };
      return { sections: existing.sections, nextCursor: existing.nextCursor ?? null, cache: 'HIT' };
    }
    if (this.inflight.has(key)) {
      this.stats.coalesced++;
      return { ...(await this.inflight.get(key)), cache: 'COALESCED' };
    }
    if (this.inflight.size >= this.config.concurrency) {
      this.stats.busy++;
      throw new AppError(503, 'SEARCH_BUSY', 'Search is busy; retry shortly');
    }
    this.stats.miss++;
    const pending = Promise.resolve().then(async () => {
      if (typeof this.provider.recommendations !== 'function') throw new Error('Recommendations not supported');
      const raw = await this.provider.recommendations(undefined, cleanCursor);
      const sections = Array.isArray(raw) ? raw : raw?.sections;
      if (!Array.isArray(sections)) throw new Error('Invalid provider response');
      const nextCursor = !Array.isArray(raw) && typeof raw?.nextCursor === 'string' && raw.nextCursor ? raw.nextCursor : null;
      const result = { sections, nextCursor };
      this.cache.set(key, result, this.config.recommendTtl ?? 900000);
      return result;
    }).catch(error => {
      this.stats.errors++;
      if (error instanceof AppError) throw error;
      throw new AppError(502, 'YOUTUBE_UNAVAILABLE', 'YouTube recommendations are unavailable');
    }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, pending);
    return { ...(await pending), cache: 'MISS' };
  }
  async moreRecommendations(cursor) {
    if (typeof this.provider.moreRecommendations !== 'function') {
      throw new AppError(501, 'RECOMMENDATIONS_MORE_UNSUPPORTED', 'Tải thêm đề xuất không được hỗ trợ.');
    }
    if (typeof cursor !== 'string' || !cursor.trim()) {
      throw new AppError(400, 'BAD_CURSOR', 'Thiếu mã phiên xem thêm.');
    }
    try {
      const result = await this.provider.moreRecommendations(cursor.trim());
      if (!result || !Array.isArray(result.items)) throw new Error('Invalid provider response');
      return {
        items: result.items,
        nextCursor: typeof result.nextCursor === 'string' && result.nextCursor ? result.nextCursor : null
      };
    } catch (error) {
      this.stats.errors++;
      if (error instanceof AppError) throw error;
      throw new AppError(502, 'YOUTUBE_UNAVAILABLE', 'Không tải thêm được đề xuất.');
    }
  }
  async playlist(playlistId, seedVideoId = null, params = null) {
    if (typeof this.provider.playlist !== 'function') {
      throw new AppError(501, 'PLAYLIST_UNSUPPORTED', 'Phát playlist chưa được hỗ trợ.');
    }
    try {
      return await this.provider.playlist(playlistId, seedVideoId, params);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(502, 'YOUTUBE_UNAVAILABLE', 'Không tải được playlist.');
    }
  }
  async video(videoId) {
    if (typeof this.provider.video !== 'function') {
      throw new AppError(501, 'URL_PLAYBACK_UNSUPPORTED', 'Phát nhạc từ URL chưa được hỗ trợ.');
    }
    try {
      return await this.provider.video(videoId);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(502, 'YOUTUBE_UNAVAILABLE', 'Không lấy được thông tin video YouTube.');
    }
  }
  async resolveUrl(url) {
    if (typeof this.provider.resolveUrl !== 'function') {
      throw new AppError(501, 'URL_PLAYBACK_UNSUPPORTED', 'Phát nhạc từ URL chưa được hỗ trợ.');
    }
    try {
      return await this.provider.resolveUrl(url);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(502, 'SOUNDCLOUD_UNAVAILABLE', 'SoundCloud search is unavailable');
    }
  }
  authStatus() {
    if (typeof this.provider.authStatus === 'function') return this.provider.authStatus();
    return { connected: false, pending: null, error: null };
  }
  async startAuth() {
    if (typeof this.provider.startDeviceAuth !== 'function') {
      throw new AppError(501, 'YOUTUBE_AUTH_UNSUPPORTED', 'Gmail login is not supported by this provider');
    }
    try {
      return await this.provider.startDeviceAuth();
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(502, 'YOUTUBE_AUTH_FAILED', 'Could not start Gmail login');
    }
  }
  async logoutAuth() {
    if (typeof this.provider.logout !== 'function') return this.authStatus();
    try {
      return await this.provider.logout();
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(502, 'YOUTUBE_AUTH_FAILED', 'Could not disconnect Gmail');
    }
  }
  metrics() {
    return { ...this.stats, entries: this.cache.size, inflight: this.inflight.size };
  }
}
