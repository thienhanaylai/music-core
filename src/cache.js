// TTL + LRU. Map insertion order is the eviction order.
export class LruTtl {
  constructor(maxEntries, now = Date.now) {
    this.maxEntries = maxEntries;
    this.now = now;
    this.entries = new Map();
  }
  get(key) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (entry.expires <= this.now()) return undefined;
    this.entries.set(key, entry);
    return entry.value;
  }
  set(key, value, ttl) {
    this.entries.delete(key);
    this.entries.set(key, { value, expires: this.now() + ttl });
    while (this.entries.size > this.maxEntries) {
      this.entries.delete(this.entries.keys().next().value);
    }
  }
  get size() { return this.entries.size; }
}
