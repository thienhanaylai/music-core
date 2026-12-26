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
  constructor(provider, config) {
    this.provider = provider;
    this.config = config;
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
      throw new AppError(502, 'YOUTUBE_UNAVAILABLE', 'YouTube metadata search is unavailable');
    }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, pending);
    return { items: await pending, cache: 'MISS' };
  }
  async recommendations() {
    const key = '__recommendations__';
    const existing = this.cache.get(key);
    if (existing !== undefined) {
      this.stats.hit++;
      return { sections: existing, cache: 'HIT' };
    }
    if (this.inflight.has(key)) {
      this.stats.coalesced++;
      return { sections: await this.inflight.get(key), cache: 'COALESCED' };
    }
    if (this.inflight.size >= this.config.concurrency) {
      this.stats.busy++;
      throw new AppError(503, 'SEARCH_BUSY', 'Search is busy; retry shortly');
    }
    this.stats.miss++;
    const pending = Promise.resolve().then(async () => {
      if (typeof this.provider.recommendations !== 'function') throw new Error('Recommendations not supported');
      const sections = await this.provider.recommendations();
      if (!Array.isArray(sections)) throw new Error('Invalid provider response');
      this.cache.set(key, sections, this.config.recommendTtl ?? 900000);
      return sections;
    }).catch(error => {
      this.stats.errors++;
      if (error instanceof AppError) throw error;
      throw new AppError(502, 'YOUTUBE_UNAVAILABLE', 'YouTube recommendations are unavailable');
    }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, pending);
    return { sections: await pending, cache: 'MISS' };
  }
  metrics() {
    return { ...this.stats, entries: this.cache.size, inflight: this.inflight.size };
  }
}
