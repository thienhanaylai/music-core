const int = (name, fallback, min, max) => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`Invalid ${name}: expected integer ${min}..${max}`);
  }
  return value;
};

export function loadConfig() {
  return {
    port: int('PORT', 8090, 1, 65535),
    host: process.env.HOST ?? '127.0.0.1',
    mopidyUrl: process.env.MOPIDY_URL ?? 'http://127.0.0.1:6680',
    eqUrl: process.env.MOPIDY_EQ_URL ?? 'http://127.0.0.1:6681',
    lang: process.env.YOUTUBE_LANG ?? 'vi',
    region: process.env.YOUTUBE_REGION ?? 'VN',
    authFile: process.env.YOUTUBE_AUTH_FILE ?? '/data/youtube-auth.json',
    historyFile: process.env.HISTORY_FILE ?? '/data/history.json',
    searchTtl: int('SEARCH_CACHE_TTL_MS', 600000, 1000, 86400000),
    suggestTtl: int('SUGGEST_CACHE_TTL_MS', 120000, 1000, 3600000),
    recommendTtl: int('RECOMMEND_CACHE_TTL_MS', 900000, 30000, 86400000),
    maxEntries: int('CACHE_MAX_ENTRIES', 512, 1, 2000),
    timeout: int('UPSTREAM_TIMEOUT_MS', 4000, 500, 15000),
    concurrency: int('MAX_UPSTREAM_CONCURRENCY', 4, 1, 16)
  };
}
