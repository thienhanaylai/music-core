export const QUICK_SEARCHES = [
  { label: 'Lofi chill', query: 'lofi chill' },
  { label: 'Tây Nguyên Sound', query: 'Tây Nguyên Sound' },
  { label: 'Bạn Có Tài Mà', query: 'Bạn Có Tài Mà' },
  { label: 'The Weeknd', query: 'The Weeknd' },
  { label: 'US-UK', query: 'US UK hits' },
  { label: 'TikTok', query: 'TikTok viral songs' },
  { label: 'Nhạc acoustic', query: 'nhạc acoustic' },
  { label: 'Sơn Tùng M-TP', query: 'Sơn Tùng M-TP' }
];

export const CURATED_SUGGESTIONS = [
  'lofi chill',
  'lofi việt',
  'lofi học bài',
  'lofi ngủ ngon',
  'lofi buồn',
  'Tây Nguyên Sound',
  'taynguyensound',
  'Tây Nguyên Sound mix',
  'Bạn Có Tài Mà',
  'BCTM',
  'bạn có tài mà remix',
  'The Weeknd',
  'The Weeknd hits',
  'The Weeknd lofi',
  'Blinding Lights',
  'Starboy',
  'US UK hits',
  'nhạc US UK',
  'nhạc Âu Mỹ',
  'nhạc US UK hay nhất',
  'billboard hot 100',
  'TikTok viral songs',
  'nhạc TikTok',
  'nhạc TikTok remix',
  'nhạc TikTok Việt',
  'TikTok 2026'
];

const normalize = value => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/g, 'd')
  .replace(/Đ/g, 'D')
  .toLowerCase()
  .trim();

export function matchCuratedSuggestions(term, limit = 5) {
  const query = normalize(term);
  if (query.length < 2) return [];
  const scored = [];
  for (const suggestion of CURATED_SUGGESTIONS) {
    const normalized = normalize(suggestion);
    if (normalized.includes(query)) {
      scored.push({ suggestion, rank: normalized.startsWith(query) ? 0 : 1 });
    }
  }
  scored.sort((a, b) => a.rank - b.rank);
  return scored.slice(0, limit).map(item => item.suggestion);
}
