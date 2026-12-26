const int = (name, fallback, min, max) => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`Invalid ${name}: expected integer ${min}..${max}`);
  }
  return value;
};

export function loadConfig() {
  const token = process.env.API_TOKEN;
  if (!token || token === 'CHANGE_ME' || token.length < 24) {
    throw new Error('Set API_TOKEN to a strong random value (at least 24 characters).');
  }
  return {
    token,
    port: int('PORT', 8090, 1, 65535),
    host: process.env.HOST ?? '127.0.0.1',
    mopidyUrl: process.env.MOPIDY_URL ?? 'http://127.0.0.1:6680',
    lang: process.env.YOUTUBE_LANG ?? 'vi',
    region: process.env.YOUTUBE_REGION ?? 'VN',
    searchTtl: int('SEARCH_CACHE_TTL_MS', 600000, 1000, 86400000),
    suggestTtl: int('SUGGEST_CACHE_TTL_MS', 120000, 1000, 3600000),
    maxEntries: int('CACHE_MAX_ENTRIES', 512, 1, 2000),
    timeout: int('UPSTREAM_TIMEOUT_MS', 4000, 500, 15000),
    concurrency: int('MAX_UPSTREAM_CONCURRENCY', 4, 1, 16)
  };
}
