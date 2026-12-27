import { chmodSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { AppError } from './errors.js';

const videoIdPattern = /^[A-Za-z0-9_-]{11}$/;
const textOf = value => typeof value === 'string' ? value : value?.text ?? value?.toString?.() ?? '';

export const INTEREST_TOPICS = [
  { id: 'lofi', title: 'Lofi chill', query: 'lofi chill', secondaryQuery: 'lofi chill mix', moreQueries: ['lofi beats to relax', 'lofi hip hop mix', 'lofi học bài', 'lofi ngủ ngon'], description: 'Nhạc lofi thư giãn, tập trung & ngủ ngon' },
  { id: 'taynguyensound', title: 'Tây Nguyên Sound', query: 'Tây Nguyên Sound', secondaryQuery: 'TaynguyenSound', moreQueries: ['TaynguyenSound mix', 'Tây Nguyên Sound 2025', 'Tây Nguyên Sound buồn', 'Tây Nguyên Sound rap'], description: 'Chất nhạc đường phố Tây Nguyên Sound' },
  { id: 'bancotaima', title: 'Bạn Có Tài Mà', query: 'Bạn Có Tài Mà', secondaryQuery: 'Bạn Có Tài Mà BCTM', moreQueries: ['Bạn Có Tài Mà rap', 'BCTM official', 'Dick Bạn Có Tài Mà', 'Bạn Có Tài Mà hay nhất'], description: 'BCTM và những bản hit quen tai' },
  { id: 'theweeknd', title: 'The Weeknd', query: 'The Weeknd', secondaryQuery: 'The Weeknd hits', moreQueries: ['The Weeknd songs', 'The Weeknd playlist', 'The Weeknd official audio', 'The Weeknd remix'], description: 'Những bản hit của The Weeknd' },
  { id: 'usuk', title: 'US-UK', query: 'US UK hits', secondaryQuery: 'US UK hits playlist', moreQueries: ['billboard hot 100', 'nhạc US UK hay nhất', 'English songs hits', 'US UK pop hits'], description: 'Nhạc Âu Mỹ thịnh hành' },
  { id: 'tiktok', title: 'TikTok', query: 'TikTok viral songs', secondaryQuery: 'nhạc TikTok', moreQueries: ['nhạc TikTok', 'TikTok trending', 'nhạc nền TikTok viral', 'TikTok 2026'], description: 'Nhạc viral TikTok đang hot' }
];

const EXTRA_RECOMMENDATION_PAGES = {
  'more-1': {
    nextCursor: 'more-2',
    topics: [
      { id: 'extra-viet', title: 'Nhạc Việt', query: 'nhạc Việt hay nhất', description: 'Nhạc Việt được yêu thích' },
      { id: 'extra-tre', title: 'Nhạc trẻ', query: 'nhạc trẻ mới nhất', description: 'Nhạc trẻ cập nhật' },
      { id: 'extra-piano', title: 'Piano', query: 'nhạc piano chill', description: 'Piano thư giãn' },
      { id: 'extra-edm', title: 'EDM', query: 'EDM remix hot', description: 'EDM & remix sôi động' },
      { id: 'extra-bolero', title: 'Bolero', query: 'bolero trữ tình hay nhất', description: 'Bolero trữ tình' },
      { id: 'extra-rap', title: 'Rap Việt', query: 'rap việt hot', description: 'Rap Việt thịnh hành' }
    ]
  },
  'more-2': {
    nextCursor: null,
    topics: [
      { id: 'extra-kpop', title: 'K-Pop', query: 'K-pop hits 2026', description: 'K-Pop thịnh hành' },
      { id: 'extra-cpop', title: 'Nhạc Hoa', query: 'nhạc Hoa hay nhất', description: 'Nhạc Hoa được yêu thích' },
      { id: 'extra-acoustic', title: 'Acoustic', query: 'acoustic chill', description: 'Acoustic mộc mạc' },
      { id: 'extra-indie', title: 'Indie', query: 'indie Việt', description: 'Indie Việt' },
      { id: 'extra-jazz', title: 'Jazz', query: 'jazz cafe', description: 'Jazz quán cà phê' },
      { id: 'extra-chill', title: 'Chill', query: 'nhạc chill cuối tuần', description: 'Chill cuối tuần' }
    ]
  }
};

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
      durationSeconds: item.is_live || item.has_live || item.live || isLiveLabel(item.duration?.text ?? item.duration?.toString?.())
        ? null
        : durationSecondsOf(item.duration),
      thumbnail: (item.thumbnails ?? []).find(t => typeof t.url === 'string' && t.url.startsWith('https://'))?.url ?? null,
      url: 'https://www.youtube.com/watch?v=' + item.id,
      playback: 'youtube',
      ...(item.is_live || item.has_live || item.live || isLiveLabel(item.duration?.text ?? item.duration?.toString?.()) ? { isLive: true } : {})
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

function textFrom(value) {
  if (!value) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value.simpleText === 'string') return value.simpleText.trim();
  if (Array.isArray(value.runs)) return value.runs.map(part => part?.text ?? '').join('').trim();
  if (typeof value.content === 'string') return value.content.trim();
  return '';
}

function isLiveLabel(value) {
  const text = String(value ?? '').trim().toLocaleLowerCase('vi');
  if (!text) return false;
  return /^(trực tiếp|truc tiep|live|livestream|đang trực tiếp|live now|streaming)$/.test(text)
    || /trực tiếp|livestream|live now/.test(text);
}

function durationFromAccessibility(label) {
  const text = String(label ?? '').trim().toLocaleLowerCase('vi');
  if (!text) return null;
  const hourMatch = text.match(/(\d+)\s*(?:giờ|hour|hours|h\b)/);
  const minuteMatch = text.match(/(\d+)\s*(?:phút|minute|minutes|min\b)/) || text.match(/(\d+)\s*(?:tiếng)/);
  const secondMatch = text.match(/(\d+)\s*(?:giây|second|seconds|sec\b)/);
  if (!hourMatch && !minuteMatch && !secondMatch) return null;
  const hours = Number(hourMatch?.[1] ?? 0);
  const minutes = Number(minuteMatch?.[1] ?? 0);
  const seconds = Number(secondMatch?.[1] ?? 0);
  return hours * 3600 + minutes * 60 + seconds;
}

function normalizeTvTile(tile) {
  if (!tile || typeof tile !== 'object') return null;
  const meta = tile.metadata?.tileMetadataRenderer;
  const title = textFrom(meta?.title);
  const selectEndpoint = tile.onSelectCommand?.watchEndpoint || tile.onSelectCommand?.reelWatchEndpoint;
  const id = selectEndpoint?.videoId
    || (videoIdPattern.test(tile.contentId ?? '') ? tile.contentId : '');
  if (!title || !videoIdPattern.test(id ?? '')) return null;
  const rawPlaylistId = typeof selectEndpoint?.playlistId === 'string' && /^[A-Za-z0-9_-]{6,80}$/.test(selectEndpoint.playlistId)
    ? selectEndpoint.playlistId
    : (/^(?:RD|PL|OLAK5uy_|VL|LL|UU)[A-Za-z0-9_-]{4,72}$/.test(String(tile.contentId ?? '')) ? tile.contentId : null);
  const playlistParams = typeof selectEndpoint?.params === 'string' && selectEndpoint.params.length <= 200
    ? selectEndpoint.params
    : null;
  let artist = '';
  for (const line of Array.isArray(meta?.lines) ? meta.lines : []) {
    for (const part of line?.lineRenderer?.items ?? []) {
      const text = textFrom(part?.lineItemRenderer?.text);
      if (!text || text === '•' || text === '·') continue;
      if (/^[\d.,]+\s*(N|K|M|Tr|tỷ)?\s*(lượt xem|views)?$/i.test(text)) continue;
      if (/^\d+\s*(giây|phút|giờ|ngày|tuần|tháng|năm|second|minute|hour|day|week|month|year)/i.test(text)) continue;
      artist = text;
      break;
    }
    if (artist) break;
  }
  const thumbnails = tile.header?.tileHeaderRenderer?.thumbnail?.thumbnails;
  const thumbUrl = Array.isArray(thumbnails)
    ? [...thumbnails].sort((a, b) => (b?.width ?? 0) - (a?.width ?? 0))
      .find(t => typeof t?.url === 'string' && t.url.startsWith('https://'))?.url
    : null;
  let durationSeconds = null;
  let isLive = false;
  let isPlaylist = tile.contentType === 'TILE_CONTENT_TYPE_PLAYLIST';
  for (const overlay of tile.header?.tileHeaderRenderer?.thumbnailOverlays ?? []) {
    const status = overlay?.thumbnailOverlayTimeStatusRenderer;
    if (!status) continue;
    const statusText = status?.text?.simpleText || textFrom(status?.text) || status?.text?.accessibility?.accessibilityData?.label || '';
    const accessibilityLabel = status?.text?.accessibility?.accessibilityData?.label || '';
    if (status?.style === 'LIVE' || status?.icon?.iconType === 'LIVE' || isLiveLabel(statusText) || isLiveLabel(accessibilityLabel)) {
      isLive = true;
    }
    if (status?.icon?.iconType === 'MIX' || /tuyển tập|playlist/i.test(statusText)) isPlaylist = true;
    const seconds = durationSecondsOf(statusText) ?? durationFromAccessibility(accessibilityLabel);
    if (Number.isFinite(seconds)) { durationSeconds = seconds; break; }
  }
  if (isLive) durationSeconds = null;
  return {
    source: 'youtube',
    id,
    title: title.slice(0, 500),
    artists: artist ? [artist.slice(0, 200)] : [],
    album: null,
    durationSeconds,
    thumbnail: thumbUrl || `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
    url: 'https://www.youtube.com/watch?v=' + id,
    playback: 'youtube',
    ...(isLive ? { isLive: true } : {}),
    ...(!isLive && isPlaylist ? { isPlaylist: true } : {}),
    ...(!isLive && isPlaylist && rawPlaylistId ? {
      playlistId: rawPlaylistId,
      ...(playlistParams ? { playlistParams } : {})
    } : {})
  };
}

function normalizePlaylistPanelEntries(data, limit = 40) {
  const items = [];
  const seenIds = new Set();
  const walk = node => {
    if (!node || typeof node !== 'object' || items.length >= limit) return;
    if (Array.isArray(node)) {
      for (const value of node) {
        walk(value);
        if (items.length >= limit) return;
      }
      return;
    }
    const renderer = node.playlistPanelVideoRenderer;
    if (renderer && typeof renderer === 'object') {
      const videoId = renderer.videoId || renderer.navigationEndpoint?.watchEndpoint?.videoId || '';
      const title = textFrom(renderer.title);
      if (videoIdPattern.test(videoId) && title && !/^\[(?:deleted|private|unavailable)[^\]]*\]/i.test(title)) {
        if (!seenIds.has(videoId)) {
          seenIds.add(videoId);
          let artist = textFrom(renderer.shortBylineText) || textFrom(renderer.longBylineText) || '';
          artist = artist.replace(/\s+(?:và|and)\s+\d+\s+(?:người khác|others?)$/i, '').replace(/\s+/g, ' ').trim().slice(0, 200);
          const durationText = renderer.lengthText?.simpleText || textFrom(renderer.lengthText);
          const thumbnails = renderer.thumbnail?.thumbnails;
          const thumb = Array.isArray(thumbnails)
            ? [...thumbnails].sort((a, b) => (b?.width ?? 0) - (a?.width ?? 0))
              .find(t => typeof t?.url === 'string' && t.url.startsWith('https://'))?.url
            : null;
          items.push({
            source: 'youtube',
            id: videoId,
            title: title.slice(0, 500),
            artists: artist ? [artist] : [],
            album: null,
            durationSeconds: durationSecondsOf(durationText),
            thumbnail: thumb || `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
            url: 'https://www.youtube.com/watch?v=' + videoId,
            playback: 'youtube'
          });
        }
      }
      return;
    }
    for (const value of Object.values(node)) {
      if (value && typeof value === 'object') {
        walk(value);
        if (items.length >= limit) return;
      }
    }
  };
  walk(data);
  return items;
}

export function normalizePlaylistPanelItems(data, limit = 40) {
  return normalizePlaylistPanelEntries(data, limit);
}

function continuationTokenFrom(value) {
  if (!value) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const token = continuationTokenFrom(item);
      if (token) return token;
    }
    return null;
  }
  if (typeof value !== 'object') return null;
  const direct = value.nextContinuationData?.continuation
    || value.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token
    || value.continuationCommand?.token
    || value.continuation;
  if (typeof direct === 'string' && direct.length > 0) return direct;
  for (const child of Object.values(value)) {
    if (child && typeof child === 'object') {
      const token = continuationTokenFrom(child);
      if (token) return token;
    }
  }
  return null;
}

export function parseTvShelves(data, fallbackTitle = 'Đề xuất cá nhân') {
  const shelves = [];
  const collectShelves = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) collectShelves(item);
      return;
    }
    const shelf = node.shelfRenderer;
    if (shelf && typeof shelf === 'object') {
      const title = textFrom(shelf.headerRenderer?.shelfHeaderRenderer?.avatarLockup?.avatarLockupRenderer?.title)
        || textFrom(shelf.headerRenderer?.shelfHeaderRenderer?.title)
        || textFrom(shelf.title);
      const list = shelf.content?.horizontalListRenderer || shelf.content?.gridRenderer || shelf.content?.itemSectionRenderer;
      const rawItems = list?.items || list?.contents || [];
      if (Array.isArray(rawItems) && rawItems.length > 0) {
        shelves.push({
          title: title || fallbackTitle,
          rawItems,
          nextContinuation: continuationTokenFrom(list?.continuations || list?.continuationItemRenderer)
        });
      }
    }
    for (const value of Object.values(node)) {
      if (value && typeof value === 'object') collectShelves(value);
    }
  };
  collectShelves(data);

  if (shelves.length === 0) {
    let gridItems = [];
    let gridContinuation = null;
    const collectGrids = node => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const item of node) collectGrids(item);
        return;
      }
      if (node.gridRenderer?.items?.length && !node.gridRenderer.items.some(item => item?.shelfRenderer)) {
        const tiles = node.gridRenderer.items.filter(item => item?.tileRenderer);
        if (tiles.length > 0) {
          gridItems = gridItems.concat(tiles);
          gridContinuation = gridContinuation || continuationTokenFrom(node.gridRenderer.continuations);
        }
      }
      for (const value of Object.values(node)) {
        if (value && typeof value === 'object') collectGrids(value);
      }
    };
    collectGrids(data);
    if (gridItems.length > 0) {
      shelves.push({ title: fallbackTitle, rawItems: gridItems, nextContinuation: gridContinuation });
    }
  }
  return shelves;
}

export function parseTvContinuation(data) {
  const root = data?.continuationContents;
  let list = null;
  if (root && typeof root === 'object') {
    if (root.horizontalListContinuation) list = root.horizontalListContinuation;
    else if (root.gridContinuation) list = root.gridContinuation;
  }
  if (!list) {
    const stack = [data];
    while (stack.length > 0 && !list) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      if (Array.isArray(node)) {
        for (const item of node) stack.push(item);
        continue;
      }
      if (node.horizontalListContinuation) list = node.horizontalListContinuation;
      else if (node.gridContinuation) list = node.gridContinuation;
      else {
        for (const value of Object.values(node)) {
          if (value && typeof value === 'object') stack.push(value);
        }
      }
    }
  }
  if (!list || typeof list !== 'object') return { rawItems: [], nextContinuation: null };
  const rawItems = Array.isArray(list.items) ? list.items : [];
  return { rawItems, nextContinuation: continuationTokenFrom(list.continuations) };
}

export function normalizeTvItems(rawItems, limit = 25) {
  const items = [];
  const seenIds = new Set();
  for (const entry of Array.isArray(rawItems) ? rawItems : []) {
    const tile = entry?.tileRenderer ?? entry;
    const item = normalizeTvTile(tile);
    if (!item || seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    items.push(item);
    if (items.length >= limit) break;
  }
  return items;
}

export function normalizeTvPersonalSections(data, fallbackTitle = 'Đề xuất cá nhân', limit = 25) {
  const sections = [];
  const seenIds = new Set();
  for (const group of parseTvShelves(data, fallbackTitle)) {
    const items = [];
    for (const entry of group.rawItems) {
      const tile = entry?.tileRenderer ?? entry;
      const item = normalizeTvTile(tile);
      if (!item || seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      items.push(item);
      if (items.length >= limit) break;
    }
    if (items.length > 0) sections.push({ title: group.title, items });
  }
  return sections;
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
    const durationObject = item.duration;
    const isLive = Boolean(item.is_live || item.has_live || item.live)
      || isLiveLabel(typeof durationObject === 'string' ? durationObject : durationObject?.text ?? durationObject?.toString?.());
    results.push({
      source: 'youtube',
      id,
      title: title.slice(0, 500),
      artists: artistsOf(item),
      album: item.album?.name ?? (typeof item.album === 'string' ? item.album : null),
      durationSeconds: isLive ? null : durationSecondsOf(item.duration),
      thumbnail: thumbnailOf(item, id),
      url: 'https://www.youtube.com/watch?v=' + id,
      playback: 'youtube',
      ...(isLive ? { isLive: true } : {})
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

export function normalizeVideoRendererData(data, limit = 15) {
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
        const liveBadge = Array.isArray(video.badges) && video.badges.some(badge => /live|trực tiếp/i.test(JSON.stringify(badge)));
        const isLive = liveBadge || isLiveLabel(lengthText);
        results.push({
          source: 'youtube',
          id,
          title: title.trim().slice(0, 500),
          artists: artist ? [String(artist).slice(0, 200)] : [],
          album: null,
          durationSeconds: isLive ? null : durationSecondsOf(lengthText),
          thumbnail: thumbUrl || `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
          url: 'https://www.youtube.com/watch?v=' + id,
          playback: 'youtube',
          ...(isLive ? { isLive: true } : {})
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

export function normalizeHtmlSearchResults(html, limit = 15) {
  const data = initialDataFromHtml(String(html || ''));
  if (!data) return [];
  return normalizeVideoRendererData(data, limit);
}

export function searchContinuationFromData(data) {
  const stack = [data];
  let visited = 0;
  while (stack.length > 0 && visited < 100000) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (let index = node.length - 1; index >= 0; index--) stack.push(node[index]);
      continue;
    }
    visited++;
    const token = node.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token
      || node.continuationEndpoint?.continuationCommand?.token;
    if (typeof token === 'string' && token.length > 0) return token;
    for (const value of Object.values(node)) {
      if (value && typeof value === 'object') stack.push(value);
    }
  }
  return null;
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
    this.recommendationCursors = new Map();
    this.playlistCache = new Map();
  }

  _pruneRecommendationCursors() {
    const now = Date.now();
    for (const [token, session] of this.recommendationCursors) {
      if (session.expires <= now) this.recommendationCursors.delete(token);
    }
    while (this.recommendationCursors.size > 800) {
      this.recommendationCursors.delete(this.recommendationCursors.keys().next().value);
    }
  }

  _createRecommendationCursor(state) {
    this._pruneRecommendationCursors();
    const token = randomUUID();
    this.recommendationCursors.set(token, { ...state, expires: Date.now() + 30 * 60 * 1000 });
    return token;
  }

  _fallbackQueriesFor(title, source = '') {
    const key = String(title || '').toLocaleLowerCase('vi');
    if (key.includes('thịnh hành')) return ['nhạc thịnh hành 2026', 'top hits 2026', 'nhạc hot nhất hiện nay', 'trending music 2026'];
    if (key.includes('video nhạc mới')) return ['music video mới 2026', 'official music video 2026', 'nhạc mới ra mắt', 'new music video 2026'];
    if (key.includes('tuyển tập')) return ['tuyển tập nhạc hay', 'playlist nhạc hay', 'nhạc tổng hợp hay nhất', 'best music playlist'];
    if (key.includes('đã xem gần đây')) return ['nhạc hay đã nghe', 'nhạc Việt hay nhất', 'nhạc chill hay', 'nhạc US UK hay'];
    if (key.includes('kênh đã đăng ký')) return ['nhạc mới official', 'music video official', 'nhạc Việt official', 'official audio'];
    if (key.includes('short')) return ['shorts nhạc hay', 'nhạc ngắn hay', 'clip nhạc hot'];
    const label = title || source || 'nhạc hay';
    return [`${label} nhạc hay`, `${label} music`, `${label} mix`];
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

  _createSearchSession(query, source, seenIds, token = null) {
    this._pruneSearchSessions();
    const sessionToken = randomUUID();
    this.searchSessions.set(sessionToken, {
      queryKey: query.toLocaleLowerCase('vi'),
      source,
      token,
      seenIds,
      expires: Date.now() + 30 * 60 * 1000
    });
    return sessionToken;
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

  async _htmlSearchPage(query, limit = 25) {
    const key = `${String(query).toLocaleLowerCase('vi')}|${limit}`;
    const cached = this.htmlSearchCache.get(key);
    if (cached && cached.expires > Date.now()) {
      return { items: [...cached.items], nextToken: cached.nextToken || null };
    }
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
    const data = initialDataFromHtml(html);
    const items = data ? normalizeVideoRendererData(data, limit) : [];
    const nextToken = data ? searchContinuationFromData(data) : null;
    if (items.length > 0) {
      if (this.htmlSearchCache.size > 120) this.htmlSearchCache.clear();
      this.htmlSearchCache.set(key, { items, nextToken, expires: Date.now() + 10 * 60 * 1000 });
    }
    return { items, nextToken };
  }

  async _htmlSearch(query, limit = 25) {
    return (await this._htmlSearchPage(query, limit)).items;
  }

  async _webSearchContinuation(token, limit = 25) {
    const yt = await this.publicClient();
    const response = await yt.actions.execute('/search', { continuation: token, client: 'WEB' });
    if (response?.success === false) {
      throw new Error(`YouTube web search continuation failed with status ${response?.status_code}`);
    }
    const data = response?.data ?? response;
    return {
      items: normalizeVideoRendererData(data, limit),
      nextToken: searchContinuationFromData(data)
    };
  }

  async _webSearchPage(query, limit = 20) {
    const initial = await this._htmlSearchPage(query, Math.max(limit, 25));
    const items = initial.items.slice(0, limit);
    const seenIds = new Set(items.map(item => item.id));
    let token = initial.nextToken;
    let rounds = 0;
    while (items.length < limit && token && rounds < 2) {
      try {
        const more = await this._webSearchContinuation(token, Math.max(limit, 25));
        for (const item of more.items) {
          if (seenIds.has(item.id)) continue;
          seenIds.add(item.id);
          items.push(item);
          if (items.length >= limit) break;
        }
        token = more.nextToken;
        rounds++;
      } catch (error) {
        console.warn('[youtube] web search continuation failed:', describeError(error));
        token = null;
        break;
      }
    }
    const nextCursor = token ? this._createSearchSession(query, null, seenIds, token) : null;
    return { items, nextCursor, hasMore: Boolean(nextCursor) };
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

  async _personalTvSections(limitPerSection) {
    if (!this.credentials && !this.sessionClient?.session?.logged_in) return [];
    const yt = await this.client();
    if (!yt?.session?.logged_in) return [];
    const requests = [
      { browseId: 'FEwhat_to_watch', fallbackTitle: 'Đề xuất cá nhân', subscriptions: false },
      { browseId: 'FEhistory', fallbackTitle: 'Đã xem gần đây', subscriptions: false },
      { browseId: 'FEsubscriptions', fallbackTitle: 'Kênh đã đăng ký', subscriptions: true }
    ];
    const settled = await Promise.allSettled(requests.map(async request => {
      // OAuth device tokens are scoped to the YouTube TV client; WEB_REMIX rejects them
      // with HTTP 400, so personalized shelves are fetched as TVHTML5 (client: 'TV').
      const response = await yt.actions.execute('/browse', { browseId: request.browseId, client: 'TV' });
      if (!response?.success) {
        throw new Error(`YouTube TV browse ${request.browseId} failed with status ${response?.status_code}`);
      }
      return { ...request, data: response.data };
    }));

    const shelfJobs = [];
    settled.forEach((entry, index) => {
      const request = requests[index];
      if (entry.status !== 'fulfilled') {
        console.warn(`[youtube] personalized feed ${request.browseId} failed: ${describeError(entry.reason)}`);
        return;
      }
      const fromHistory = request.browseId === 'FEhistory';
      const fromSubscriptions = request.subscriptions;
      let shelves = parseTvShelves(entry.value.data, request.fallbackTitle);
      if (fromSubscriptions) shelves = shelves.slice(0, 1);
      const isMusicShelf = title => {
        if (fromHistory || fromSubscriptions) return true;
        if (/(phim|du lịch|trò chơi|game|thể thao|tin tức|ẩm thực|nấu ăn|vlog|võ thuật|hài|podcast)/i.test(title)) return false;
        return /(nghe lại|nhạc|music|bài hát|playlist|mix|kết hợp|đề xuất|tuyển tập|ca khúc)/i.test(title);
      };
      for (const shelf of shelves) {
        if (!isMusicShelf(shelf.title)) continue;
        const title = fromSubscriptions ? 'Kênh đã đăng ký' : shelf.title;
        shelfJobs.push({
          title,
          rawItems: shelf.rawItems,
          nextContinuation: shelf.nextContinuation,
          expand: !fromHistory
        });
      }
    });

    const expanded = await Promise.all(shelfJobs.map(async job => {
      const rawItems = [...job.rawItems];
      let token = job.nextContinuation;
      let rounds = 0;
      // Expand TV shelves with their continuation token to show more recommendations per shelf.
      while (token && job.expand && rounds < 2 && rawItems.length < limitPerSection) {
        try {
          const response = await yt.actions.execute('/browse', { continuation: token, client: 'TV' });
          if (!response?.success) break;
          const parsed = parseTvContinuation(response.data);
          if (parsed.rawItems.length === 0) break;
          rawItems.push(...parsed.rawItems);
          token = parsed.nextContinuation;
          rounds++;
        } catch (error) {
          console.warn(`[youtube] personalized shelf continuation failed: ${describeError(error)}`);
          break;
        }
      }
      return { title: job.title, items: normalizeTvItems(rawItems, limitPerSection), nextContinuation: token };
    }));

    const sections = [];
    const seenTitles = new Set();
    for (const section of expanded) {
      if (section.items.length === 0) continue;
      const titleKey = section.title.toLocaleLowerCase('vi');
      if (seenTitles.has(titleKey)) continue;
      seenTitles.add(titleKey);
      const seenIds = new Set(section.items.map(item => item.id));
      let nextCursor = null;
      if (section.nextContinuation) {
        nextCursor = this._createRecommendationCursor({
          type: 'tv',
          nextContinuation: section.nextContinuation,
          seenIds,
          limit: limitPerSection,
          pageSize: 20
        });
      } else {
        const queries = this._fallbackQueriesFor(section.title, 'personal');
        if (queries.length > 0) {
          nextCursor = this._createRecommendationCursor({
            type: 'queries',
            queries,
            queryIndex: 0,
            seenIds,
            limit: limitPerSection,
            pageSize: 20
          });
        }
      }
      sections.push({
        id: `personal-${sections.length + 1}`,
        title: section.title,
        source: 'personal',
        items: section.items,
        ...(nextCursor ? { nextCursor } : {})
      });
    }
    return sections;
  }

  async searchPage(query, limit = 20, cursor = null) {
    if (cursor) return this._searchContinuation(query, limit, cursor);
    // Regular YouTube search matches the ranking users see on youtube.com
    // (YouTube Music's song catalog returned different uploads for the same query).
    try {
      const page = await this._webSearchPage(query, limit);
      if (page.items.length > 0) return page;
    } catch (error) {
      console.warn('[youtube] YouTube search page failed; trying YouTube Music search:', describeError(error));
    }
    let lastError = null;
    if (!this._isSearchBlocked()) {
      try {
        const yt = await this.publicClient();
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
      if (session.token) {
        const more = await this._webSearchContinuation(session.token, Math.max(limit, 25));
        const fresh = [];
        for (const item of more.items) {
          if (session.seenIds.has(item.id)) continue;
          session.seenIds.add(item.id);
          fresh.push(item);
          if (fresh.length >= limit) break;
        }
        if (fresh.length === 0 && !more.nextToken) return { items: [], nextCursor: null, hasMore: false };
        const nextCursor = more.nextToken
          ? this._createSearchSession(query, null, session.seenIds, more.nextToken)
          : null;
        return { items: fresh, nextCursor, hasMore: Boolean(nextCursor) };
      }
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
      this._handleSearchFailure(error, 'search continuation');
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
      // Always use the anonymous YouTube session: OAuth device tokens are TV-client
      // scoped and YouTube rejects WEB_REMIX/WEB requests that carry them (HTTP 400).
      const yt = await this.publicClient();
      return normalizeSuggestions(await yt.music.getSearchSuggestions(query), limit);
    } catch (error) {
      if (isTimeoutError(error)) {
        throw new AppError(504, 'YOUTUBE_TIMEOUT', 'YouTube suggestions timed out');
      }
      throw error;
    }
  }

  async _moreFromTv(session) {
    const yt = await this.client();
    if (!yt?.session?.logged_in) {
      throw new AppError(502, 'YOUTUBE_AUTH_REQUIRED', 'Phiên Gmail cần được kết nối lại để tải thêm mục cá nhân hoá.');
    }
    const rawItems = [];
    let token = session.nextContinuation;
    let rounds = 0;
    while (token && rounds < 2 && rawItems.length < session.limit * 2) {
      const response = await yt.actions.execute('/browse', { continuation: token, client: 'TV' });
      if (!response?.success) break;
      const parsed = parseTvContinuation(response.data);
      if (parsed.rawItems.length === 0) { token = null; break; }
      rawItems.push(...parsed.rawItems);
      token = parsed.nextContinuation;
      rounds++;
    }
    const seenIds = new Set(session.seenIds);
    const items = [];
    for (const item of normalizeTvItems(rawItems, session.limit)) {
      if (seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      items.push(item);
      if (items.length >= session.pageSize) break;
    }
    const nextCursor = token
      ? this._createRecommendationCursor({ ...session, seenIds, nextContinuation: token })
      : null;
    return { items, nextCursor };
  }

  async _moreFromQueries(session) {
    const seenIds = new Set(session.seenIds);
    const items = [];
    let queryIndex = session.queryIndex;
    let lastError = null;
    while (queryIndex < session.queries.length && items.length < session.pageSize) {
      const query = session.queries[queryIndex++];
      let found = [];
      try {
        found = await this._htmlSearch(query, Math.max(session.limit, 25));
      } catch (error) {
        lastError = error;
        console.warn(`[youtube] section more query failed (${query}): ${describeError(error)}`);
        continue;
      }
      for (const item of found) {
        if (seenIds.has(item.id)) continue;
        seenIds.add(item.id);
        items.push(item);
        if (items.length >= session.pageSize) break;
      }
    }
    if (items.length === 0 && lastError) {
      if (isTimeoutError(lastError)) {
        throw new AppError(504, 'YOUTUBE_TIMEOUT', 'Tải thêm đề xuất bị quá thời gian.');
      }
      throw new AppError(502, 'YOUTUBE_UNAVAILABLE', 'Không tải thêm được đề xuất.');
    }
    const nextCursor = queryIndex < session.queries.length
      ? this._createRecommendationCursor({ ...session, seenIds, queryIndex })
      : null;
    return { items, nextCursor };
  }

  async moreRecommendations(cursor) {
    const session = this.recommendationCursors.get(cursor);
    if (!session || session.expires <= Date.now()) {
      if (session) this.recommendationCursors.delete(cursor);
      throw new AppError(400, 'BAD_CURSOR', 'Phiên xem thêm đã hết hạn. Hãy tải lại đề xuất.');
    }
    try {
      if (session.type === 'tv') return await this._moreFromTv(session);
      return await this._moreFromQueries(session);
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.warn('[youtube] more recommendations failed:', describeError(error));
      throw new AppError(502, 'YOUTUBE_UNAVAILABLE', 'Không tải thêm được đề xuất.');
    }
  }

  async video(videoId) {
    if (!videoIdPattern.test(videoId ?? '')) throw new AppError(400, 'BAD_VIDEO_ID', 'Mã video YouTube không hợp lệ.');
    let details = null;
    try {
      const yt = await this.publicClient();
      const response = await yt.actions.execute('/player', { videoId, client: 'WEB' });
      details = response?.data?.videoDetails || null;
    } catch (error) {
      console.warn(`[youtube] player metadata failed for ${videoId}: ${describeError(error)}`);
    }
    if (details && typeof details.title === 'string' && details.title.trim()) {
      const length = Number(details.lengthSeconds);
      const isLive = Boolean(details.isLiveContent) && !(Number.isFinite(length) && length > 0);
      const thumbnails = details.thumbnail?.thumbnails;
      const thumb = Array.isArray(thumbnails)
        ? [...thumbnails].sort((a, b) => (b?.width ?? 0) - (a?.width ?? 0))
          .find(t => typeof t?.url === 'string' && t.url.startsWith('https://'))?.url
        : null;
      return {
        source: 'youtube',
        id: videoId,
        title: details.title.trim().slice(0, 500),
        artists: details.author ? [String(details.author).slice(0, 200)] : [],
        album: null,
        durationSeconds: isLive ? null : (Number.isFinite(length) && length > 0 ? Math.round(length) : null),
        thumbnail: thumb || `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        playback: 'youtube',
        ...(isLive ? { isLive: true } : {})
      };
    }
    try {
      const response = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`, {
        headers: HTML_HEADERS,
        signal: AbortSignal.timeout(Math.max(Number(this.config.timeout) || 4000, 8000))
      });
      if (response.ok) {
        const data = await response.json();
        const title = typeof data?.title === 'string' ? data.title.trim() : '';
        if (title) {
          return {
            source: 'youtube',
            id: videoId,
            title: title.slice(0, 500),
            artists: data.author_name ? [String(data.author_name).slice(0, 200)] : [],
            album: null,
            durationSeconds: null,
            thumbnail: typeof data.thumbnail_url === 'string' && data.thumbnail_url.startsWith('https://')
              ? data.thumbnail_url
              : `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
            url: `https://www.youtube.com/watch?v=${videoId}`,
            playback: 'youtube'
          };
        }
      }
    } catch (error) {
      console.warn(`[youtube] oEmbed metadata failed for ${videoId}: ${describeError(error)}`);
    }
    return {
      source: 'youtube',
      id: videoId,
      title: 'Video YouTube',
      artists: [],
      album: null,
      durationSeconds: null,
      thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      playback: 'youtube'
    };
  }

  async playlist(playlistId, seedVideoId = null, params = null) {
    const cleanId = typeof playlistId === 'string' && /^[A-Za-z0-9_-]{6,80}$/.test(playlistId) ? playlistId : '';
    if (!cleanId) throw new AppError(400, 'BAD_PLAYLIST', 'Mã playlist không hợp lệ.');
    const cleanSeed = videoIdPattern.test(seedVideoId ?? '')
      ? seedVideoId
      : (cleanId.startsWith('RD') && videoIdPattern.test(cleanId.slice(2)) ? cleanId.slice(2) : '');
    const cleanParams = typeof params === 'string' && /^[A-Za-z0-9_%-]{1,200}$/.test(params) ? params : 'OALAAQE%3D';
    const cacheKey = `${cleanId}:${cleanSeed}:${cleanParams}`;
    const cached = this.playlistCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      return { ...cached.value, cache: 'HIT' };
    }
    const yt = await this.publicClient();
    let items = [];
    let lastError = null;
    const attempts = [];
    if (cleanSeed) {
      attempts.push({ videoId: cleanSeed, playlistId: cleanId, params: cleanParams, client: 'WEB' });
      if (cleanParams !== 'OALAAQE%3D') {
        attempts.push({ videoId: cleanSeed, playlistId: cleanId, params: 'OALAAQE%3D', client: 'WEB' });
      }
    }
    for (const body of attempts) {
      try {
        const response = await yt.actions.execute('/next', body);
        if (response?.success === false) continue;
        const found = normalizePlaylistPanelEntries(response?.data ?? response, 40);
        if (found.length > 0) {
          items = found;
          break;
        }
      } catch (error) {
        lastError = error;
        console.warn(`[youtube] playlist resolve failed (${cleanId}): ${describeError(error)}`);
      }
    }
    if (items.length === 0) {
      // Standard playlists (PL..., OLAK5uy_...) resolve through YouTube Music even without a seed video.
      try {
        const playlist = await yt.music.getPlaylist(cleanId);
        const rawItems = Array.isArray(playlist?.items)
          ? playlist.items
          : (Array.isArray(playlist?.contents) ? playlist.contents : []);
        const normalized = normalizeMusicResults({ contents: [{ contents: rawItems }] }, 50);
        if (normalized.length > 0) items = normalized;
      } catch (error) {
        lastError = lastError || error;
        console.warn(`[youtube] playlist browse failed (${cleanId}): ${describeError(error)}`);
      }
    }
    if (items.length === 0) {
      if (isTimeoutError(lastError)) {
        throw new AppError(504, 'YOUTUBE_TIMEOUT', 'Tải playlist bị quá thời gian.');
      }
      throw new AppError(404, 'PLAYLIST_EMPTY', 'Không tìm thấy bài hát trong playlist này.');
    }
    const seedIndex = items.findIndex(item => item.id === cleanSeed);
    if (seedIndex > 0) {
      const [seedItem] = items.splice(seedIndex, 1);
      items.unshift(seedItem);
    }
    const value = { playlistId: cleanId, items };
    this.playlistCache.set(cacheKey, { value, expires: Date.now() + 10 * 60 * 1000 });
    while (this.playlistCache.size > 120) {
      this.playlistCache.delete(this.playlistCache.keys().next().value);
    }
    return { ...value, cache: 'MISS' };
  }

  async _extraRecommendations(cursor, limitPerSection) {
    const page = EXTRA_RECOMMENDATION_PAGES[cursor];
    if (!page) throw new AppError(400, 'BAD_CURSOR', 'Trang đề xuất không hợp lệ hoặc đã hết.');
    const results = await mapLimit(page.topics, 6, async topic => {
      try {
        const items = await this._htmlTopicItems(topic, limitPerSection);
        return { topic, items };
      } catch (error) {
        console.warn(`[youtube] extra topic ${topic.id} failed: ${describeError(error)}`);
        return { topic, items: [] };
      }
    });
    const sections = [];
    for (const { topic, items } of results) {
      if (items.length === 0) continue;
      const seenIds = new Set(items.map(item => item.id));
      const queries = Array.isArray(topic.moreQueries) && topic.moreQueries.length > 0
        ? topic.moreQueries
        : [`${topic.query} mix`, `${topic.query} songs`, `${topic.query} playlist`];
      const nextCursor = queries.length > 0
        ? this._createRecommendationCursor({ type: 'queries', queries, queryIndex: 0, seenIds, limit: limitPerSection, pageSize: 20 })
        : null;
      sections.push({
        id: `interest-${topic.id}`,
        title: topic.title,
        source: 'interest',
        description: topic.description,
        query: topic.query,
        items,
        ...(nextCursor ? { nextCursor } : {})
      });
    }
    return { sections, nextCursor: page.nextCursor || null };
  }

  async recommendations(limitPerSection = 25, cursor = null) {
    if (cursor) return this._extraRecommendations(cursor, limitPerSection);
    const buckets = { interest: [], explore: [], home: [] };
    const seenTitles = new Set();
    const failures = [];

    const addFeedSections = (result, source) => {
      for (const shelf of result?.sections ?? []) {
        const title = String(shelf?.header?.title?.toString?.() ?? shelf?.title?.toString?.() ?? '').trim();
        const items = normalizeFeedShelf(shelf?.contents, limitPerSection);
        if (!title || items.length === 0) continue;
        const key = title.toLocaleLowerCase('vi');
        if (seenTitles.has(key)) continue;
        seenTitles.add(key);
        const seenIds = new Set(items.map(item => item.id));
        const queries = this._fallbackQueriesFor(title, source);
        const nextCursor = queries.length > 0
          ? this._createRecommendationCursor({ type: 'queries', queries, queryIndex: 0, seenIds, limit: limitPerSection, pageSize: 20 })
          : null;
        buckets[source].push({
          id: `${source}-${buckets[source].length + 1}`,
          title: title.slice(0, 120),
          source,
          items,
          ...(nextCursor ? { nextCursor } : {})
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

    // Personalized Gmail shelves (YouTube TV client). Failures here never break public data.
    const personalPromise = this._personalTvSections(limitPerSection).catch(error => {
      failures.push(error);
      console.warn(`[youtube] personalized shelves failed: ${describeError(error)}`);
      return [];
    });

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

    try {
      // Always use the anonymous session here. OAuth device-code credentials are scoped
      // to the YouTube TV client; sending them to WEB_REMIX makes YouTube answer HTTP 400
      // ("invalid argument") and breaks every public Music feed too.
      const yt = await this.publicClient();
      await collectFeeds(yt, ['explore', 'home']);
    } catch (error) {
      failures.push(error);
      console.warn(`[youtube] recommendation client failed: ${describeError(error)}`);
    }

    // YouTube Music's explore/home items often omit duration metadata. Replace those
    // shelves with equivalent public YouTube HTML search results that include durations.
    const feedSections = [...buckets.explore, ...buckets.home];
    await Promise.all(feedSections.map(async section => {
      const missingDurations = section.items.some(item => !item.isLive && item.durationSeconds == null && !item.isPlaylist);
      if (!missingDurations) return;
      const queries = this._fallbackQueriesFor(section.title, section.source);
      for (let index = 0; index < Math.min(2, queries.length); index++) {
        try {
          const htmlItems = await this._htmlSearch(queries[index], limitPerSection);
          const complete = htmlItems.filter(item => item.isLive || item.durationSeconds != null || item.isPlaylist);
          if (complete.length === 0) continue;
          section.items = complete.slice(0, limitPerSection);
          const seenIds = new Set(section.items.map(item => item.id));
          const remaining = queries.slice(index + 1);
          section.nextCursor = remaining.length > 0
            ? this._createRecommendationCursor({ type: 'queries', queries: remaining, queryIndex: 0, seenIds, limit: limitPerSection, pageSize: 20 })
            : null;
          return;
        } catch (error) {
          console.warn(`[youtube] duration feed fallback failed (${queries[index]}): ${describeError(error)}`);
        }
      }
    }));

    const [personalSections, topicResults] = await Promise.all([personalPromise, topicsPromise]);
    for (const { topic, items } of topicResults) {
      if (items.length === 0) continue;
      const key = topic.title.toLocaleLowerCase('vi');
      if (seenTitles.has(key)) continue;
      seenTitles.add(key);
      const seenIds = new Set(items.map(item => item.id));
      const queries = Array.isArray(topic.moreQueries) && topic.moreQueries.length > 0
        ? topic.moreQueries
        : [`${topic.query} mix`, `${topic.query} songs`, `${topic.query} playlist`];
      const nextCursor = queries.length > 0
        ? this._createRecommendationCursor({ type: 'queries', queries, queryIndex: 0, seenIds, limit: limitPerSection, pageSize: 20 })
        : null;
      buckets.interest.push({
        id: `interest-${topic.id}`,
        title: topic.title,
        source: 'interest',
        description: topic.description,
        query: topic.query,
        items,
        ...(nextCursor ? { nextCursor } : {})
      });
    }

    const sections = [...personalSections, ...buckets.interest, ...buckets.explore, ...buckets.home];
    if (sections.length === 0) {
      console.warn('[youtube] all recommendation sources failed: ' + failures.map(describeError).join(' | '));
      if (failures.some(isTimeoutError)) {
        throw new AppError(504, 'YOUTUBE_TIMEOUT', 'YouTube recommendations timed out');
      }
      if (failures[0] instanceof AppError) throw failures[0];
      throw new AppError(502, 'YOUTUBE_UNAVAILABLE', 'YouTube recommendations are unavailable');
    }
    return { sections, nextCursor: 'more-1' };
  }
}
