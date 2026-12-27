import test from 'node:test';
import assert from 'node:assert/strict';
import { LruTtl } from '../src/cache.js';
import { SearchService } from '../src/search-service.js';
import { YoutubeMetadataProvider, normalizeMusicResults, normalizeSearchContinuation, normalizeTvPersonalSections, parseTvShelves, parseTvContinuation, normalizeTvItems, normalizeSuggestions, normalizeFeedShelf, normalizeHtmlSearchResults, normalizePlaylistPanelItems, searchContinuationFromData } from '../src/youtube.js';
import { createApp } from '../src/app.js';
import { localUri, playableUri, youtubeTrackUri, MopidyClient, MopidyEqClient } from '../src/mopidy.js';
import { parsePlaybackUrl } from '../src/url-playback.js';
import { HistoryStore } from '../src/history.js';
import { normalizeSoundCloudTrack, soundCloudUri } from '../src/soundcloud.js';
import { createServer } from 'node:http';
import { unlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const config = { maxEntries: 4, searchTtl: 1000, suggestTtl: 100, concurrency: 2 };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const sampleUri = 'local:track:music%20sample.wav';

test('LRU eviction, refresh on access, expiry', () => {
  let now = 0;
  const c = new LruTtl(2, () => now);
  c.set('a', 1, 30); c.set('b', 2, 100);
  assert.equal(c.get('a'), 1);
  c.set('c', 3, 100);
  assert.equal(c.get('b'), undefined);
  now = 30;
  assert.equal(c.get('a'), undefined);
  assert.equal(c.get('c'), 3);
});

test('dedup, normalization, and cache hit', async () => {
  let calls = 0;
  const service = new SearchService({ search: async q => { calls++; await sleep(25); return [q]; } }, config);
  const [a,b] = await Promise.all([service.request('search',' nhạc  thử '), service.request('search','NHẠC THỬ')]);
  assert.equal(calls, 1); assert.equal(a.cache, 'MISS'); assert.equal(b.cache, 'COALESCED');
  assert.equal((await service.request('search','nhạc thử')).cache, 'HIT');
});

test('bounded upstream concurrency and failure is never cached', async () => {
  let calls = 0;
  const service = new SearchService({ search: async () => { calls++; await sleep(20); throw Error('upstream'); } }, config);
  const a = service.request('search','query a').catch(e => e);
  const b = service.request('search','query b').catch(e => e);
  await assert.rejects(service.request('search','query c'), { code: 'SEARCH_BUSY' });
  assert.equal((await a).code, 'YOUTUBE_UNAVAILABLE'); await b;
  await assert.rejects(service.request('search','query a'), { code: 'YOUTUBE_UNAVAILABLE' });
  assert.equal(calls, 3);
});

test('music metadata normalization and suggestions', () => {
  const song = { item_type:'song', id:'abcdefghijk', title:'Original test item', artists:[{name:'Test'}], duration:{seconds:12}, thumbnails:[{url:'https://example.com/thumb.png'}] };
  const section = {contents:[song, song, {...song, item_type:'album'}]};
  const items = normalizeMusicResults({contents:[section]}, 15);
  assert.equal(items.length, 1); assert.equal(items[0].playback, 'youtube');
  assert.equal(items[0].durationSeconds, 12);
  assert.deepEqual(normalizeSuggestions([{contents:[{suggestion:{text:'test'}},{suggestion:'test'}]}], 8), ['test']);
});

test('local URI validation rejects external sources and traversal', () => {
  assert.equal(localUri(sampleUri), sampleUri);
  for (const invalid of ['https://example.net/media.mp3','yt:video:abcdefghijk','local:track:../secret','local:track:%2e%2e/secret','local:track:/etc/passwd','local:track:%00x']) {
    assert.throws(() => localUri(invalid));
  }
});

test('feed shelf normalization supports trending/home items and fallback thumbnails', () => {
  const items = normalizeFeedShelf([
    { item_type: 'song', id: 'abcdefghijk', title: 'Trending song', artists: [{ name: 'Artist A' }], duration: { seconds: 185 }, thumbnail: { contents: [{ url: 'https://example.com/a.jpg' }] } },
    { item_type: 'video', id: 'abcdefghijk', title: 'Duplicate' },
    { item_type: 'video', id: 'lmnopqrstuv', title: 'New video', author: { name: 'Creator' }, duration: { text: '3:05' } },
    { item_type: 'playlist', id: 'zzzzzzzzzzz', title: 'Ignored playlist' },
    { item_type: 'song', id: 'bad', title: 'Invalid id' }
  ], 10);
  assert.equal(items.length, 2);
  assert.equal(items[0].thumbnail, 'https://example.com/a.jpg');
  assert.equal(items[1].thumbnail, 'https://i.ytimg.com/vi/lmnopqrstuv/mqdefault.jpg');
  assert.equal(items[1].durationSeconds, 185);
  assert.deepEqual(items[1].artists, ['Creator']);
});

test('search continuation normalization keeps song/video entries', () => {
  const result = { contents: { contents: [
    { item_type: 'song', id: 'abcdefghijk', title: 'Next song', artists: [{ name: 'Artist B' }], duration: { seconds: 200 }, thumbnails: [{ url: 'https://example.com/b.jpg' }] },
    { item_type: 'video', id: 'lmnopqrstuv', title: 'Next video', author: { name: 'Creator' }, duration: { text: '4:02' } },
    { item_type: 'playlist', id: 'zzzzzzzzzzz', title: 'Ignored' }
  ] } };
  const items = normalizeSearchContinuation(result, 10);
  assert.equal(items.length, 2);
  assert.equal(items[0].title, 'Next song');
  assert.deepEqual(items[0].artists, ['Artist B']);
  assert.equal(items[1].durationSeconds, 242);
});

test('TV tiles expose duration, live and playlist badges', () => {
  const make = (id, title, overlay, contentType) => ({ tileRenderer: {
    contentType,
    metadata: { tileMetadataRenderer: { title: { simpleText: title }, lines: [] } },
    header: { tileHeaderRenderer: { thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: overlay }] } },
    onSelectCommand: { watchEndpoint: { videoId: id } }
  } });
  const live = make('abcdefghijk', 'Live stream', { text: { runs: [{ text: 'TRỰC TIẾP' }] }, style: 'LIVE', icon: { iconType: 'LIVE' } }, 'TILE_CONTENT_TYPE_VIDEO').tileRenderer;
  const playlist = make('lmnopqrstuv', 'Playlist mix', { text: { runs: [{ text: 'Tuyển tập' }] }, style: 'DEFAULT', icon: { iconType: 'MIX' } }, 'TILE_CONTENT_TYPE_PLAYLIST').tileRenderer;
  playlist.contentId = 'RDlmnopqrstuv';
  playlist.onSelectCommand.watchEndpoint.playlistId = 'RDlmnopqrstuv';
  playlist.onSelectCommand.watchEndpoint.params = 'OALAAQE%3D';
  const accessibilityOnly = make('qrstuvwxyz0', 'Long video', { text: { accessibility: { accessibilityData: { label: '1 giờ, 2 phút, 3 giây' } } }, style: 'DEFAULT' }, 'TILE_CONTENT_TYPE_VIDEO').tileRenderer;
  const normalTime = make('bcdefghijkl', 'Short video', { text: { simpleText: '4:05' }, style: 'DEFAULT' }, 'TILE_CONTENT_TYPE_VIDEO').tileRenderer;
  const items = normalizeTvItems([live, playlist, accessibilityOnly, normalTime].map(tileRenderer => ({ tileRenderer })), 10);
  assert.equal(items.length, 4);
  assert.equal(items[0].isLive, true);
  assert.equal(items[0].durationSeconds, null);
  assert.equal(items[1].isPlaylist, true);
  assert.equal(items[1].playlistId, 'RDlmnopqrstuv');
  assert.equal(items[1].playlistParams, 'OALAAQE%3D');
  assert.equal(items[1].durationSeconds, null);
  assert.equal(items[2].durationSeconds, 3723);
  assert.equal(items[3].durationSeconds, 245);
});

test('Playlist panel items normalize videos, durations, artists and skip unavailable entries', () => {
  const panel = {
    contents: { singleColumnResults: { results: [
      { playlistPanelVideoRenderer: {
        videoId: 'lmnopqrstuv',
        title: { simpleText: 'Seed song' },
        shortBylineText: { runs: [{ text: 'Ca sĩ B' }] },
        lengthText: { simpleText: '3:05' },
        thumbnail: { thumbnails: [{ url: 'https://example.com/small.jpg', width: 120 }, { url: 'https://example.com/big.jpg', width: 480 }] }
      } },
      { playlistPanelVideoRenderer: {
        videoId: 'qrstuvwxyz0',
        title: { runs: [{ text: 'Next song' }] },
        shortBylineText: { runs: [{ text: 'Ca sĩ C' }] },
        lengthText: { simpleText: '1:02' },
        thumbnail: { thumbnails: [{ url: 'https://example.com/c.jpg' }] }
      } },
      { playlistPanelVideoRenderer: {
        videoId: 'abcdefghijk',
        title: { simpleText: '[Deleted video]' },
        lengthText: { simpleText: '2:00' }
      } },
      { playlistPanelVideoRenderer: {
        videoId: 'qrstuvwxyz0',
        title: { simpleText: 'Next song' },
        shortBylineText: { runs: [{ text: 'Duplicate' }] },
        lengthText: { simpleText: '1:02' }
      } }
    ] } }
  };
  const items = normalizePlaylistPanelItems(panel, 10);
  assert.equal(items.length, 2);
  assert.equal(items[0].id, 'lmnopqrstuv');
  assert.equal(items[0].artists[0], 'Ca sĩ B');
  assert.equal(items[0].durationSeconds, 185);
  assert.equal(items[0].thumbnail, 'https://example.com/big.jpg');
  assert.equal(items[1].id, 'qrstuvwxyz0');
  assert.equal(items[1].durationSeconds, 62);
  assert.equal(items[1].artists[0], 'Ca sĩ C');
});

test('Playlist resolver calls anonymous next endpoint, puts seed first and caches', async () => {
  const provider = new YoutubeMetadataProvider({ lang: 'vi', region: 'VN', timeout: 1000, authFile: '' });
  const calls = [];
  provider.publicClient = async () => ({
    actions: {
      execute: async (endpoint, body) => {
        calls.push({ endpoint, body });
        return {
          success: true,
          data: { contents: { results: [
            { playlistPanelVideoRenderer: { videoId: 'qrstuvwxyz0', title: { simpleText: 'Mix two' }, lengthText: { simpleText: '4:00' } } },
            { playlistPanelVideoRenderer: { videoId: 'lmnopqrstuv', title: { simpleText: 'Mix seed' }, lengthText: { simpleText: '3:00' } } }
          ] } }
        };
      }
    }
  });
  const result = await provider.playlist('RDlmnopqrstuv', 'lmnopqrstuv', 'OALAAQE%3D');
  assert.equal(result.playlistId, 'RDlmnopqrstuv');
  assert.equal(result.cache, 'MISS');
  assert.deepEqual(result.items.map(item => item.id), ['lmnopqrstuv', 'qrstuvwxyz0']);
  assert.deepEqual(calls[0], {
    endpoint: '/next',
    body: { videoId: 'lmnopqrstuv', playlistId: 'RDlmnopqrstuv', params: 'OALAAQE%3D', client: 'WEB' }
  });
  const cached = await provider.playlist('RDlmnopqrstuv', 'lmnopqrstuv', 'OALAAQE%3D');
  assert.equal(cached.cache, 'HIT');
  assert.equal(calls.length, 1);
});

test('Playlist resolver falls back to YouTube Music playlist without a seed video', async () => {
  const provider = new YoutubeMetadataProvider({ lang: 'vi', region: 'VN', timeout: 1000, authFile: '' });
  provider.publicClient = async () => ({
    actions: { execute: async () => ({ success: false }) },
    music: {
      getPlaylist: async () => ({ items: [{
        item_type: 'song', id: 'qrstuvwxyz0', title: 'Playlist song', artists: [{ name: 'Ca sĩ C' }],
        duration: { seconds: 125 }, thumbnails: [{ url: 'https://example.com/p.jpg' }]
      }] })
    }
  });
  const result = await provider.playlist('PLabcdefghijk', null, null);
  assert.equal(result.playlistId, 'PLabcdefghijk');
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, 'qrstuvwxyz0');
  assert.equal(result.items[0].durationSeconds, 125);
  assert.deepEqual(result.items[0].artists, ['Ca sĩ C']);
});

test('YouTube video resolver reads player details and falls back to oEmbed', async () => {
  const provider = new YoutubeMetadataProvider({ lang: 'vi', region: 'VN', timeout: 1000, authFile: '' });
  let playerCalls = 0;
  provider.publicClient = async () => ({
    actions: {
      execute: async (endpoint, body) => {
        playerCalls++;
        assert.equal(endpoint, '/player');
        assert.equal(body.client, 'WEB');
        return { success: true, data: { videoDetails: {
          videoId: 'abcdefghijk', title: 'URL video', author: 'Channel URL', lengthSeconds: '321',
          isLiveContent: false, thumbnail: { thumbnails: [{ url: 'https://example.com/u.jpg', width: 1280 }] }
        } } };
      }
    }
  });
  const item = await provider.video('abcdefghijk');
  assert.equal(playerCalls, 1);
  assert.equal(item.title, 'URL video');
  assert.deepEqual(item.artists, ['Channel URL']);
  assert.equal(item.durationSeconds, 321);
  assert.equal(item.thumbnail, 'https://example.com/u.jpg');
  assert.equal(item.url, 'https://www.youtube.com/watch?v=abcdefghijk');
  provider.publicClient = async () => ({
    actions: { execute: async () => ({ success: false, data: { playabilityStatus: {} } }) }
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ title: 'oEmbed video', author_name: 'oEmbed author', thumbnail_url: 'https://example.com/o.jpg' }) });
  try {
    const fallback = await provider.video('lmnopqrstuv');
    assert.equal(fallback.title, 'oEmbed video');
    assert.equal(fallback.durationSeconds, null);
    assert.deepEqual(fallback.artists, ['oEmbed author']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('URL parser accepts YouTube videos, playlists and SoundCloud links', () => {
  assert.deepEqual(parsePlaybackUrl('https://www.youtube.com/watch?v=abcdefghijk'), { kind: 'youtube-video', videoId: 'abcdefghijk', url: 'https://www.youtube.com/watch?v=abcdefghijk' });
  assert.equal(parsePlaybackUrl('https://youtu.be/lmnopqrstuv').videoId, 'lmnopqrstuv');
  assert.equal(parsePlaybackUrl('https://www.youtube.com/shorts/qrstuvwxyz0').videoId, 'qrstuvwxyz0');
  const playlist = parsePlaybackUrl('https://www.youtube.com/playlist?list=RDabcdefghijk');
  assert.equal(playlist.kind, 'youtube-playlist');
  assert.equal(playlist.playlistId, 'RDabcdefghijk');
  assert.equal(playlist.videoId, 'abcdefghijk');
  const watchPlaylist = parsePlaybackUrl('https://music.youtube.com/watch?v=lmnopqrstuv&list=PLabcdefghijk');
  assert.equal(watchPlaylist.kind, 'youtube-playlist');
  assert.equal(watchPlaylist.videoId, 'lmnopqrstuv');
  assert.equal(watchPlaylist.playlistId, 'PLabcdefghijk');
  const soundcloud = parsePlaybackUrl('https://m.soundcloud.com/artist/track-name?si=abc');
  assert.equal(soundcloud.kind, 'soundcloud');
  assert.equal(soundcloud.url, 'https://soundcloud.com/artist/track-name?si=abc');
  for (const bad of ['', 'https://example.com/song', 'https://www.youtube.com/watch?v=bad', 'https://soundcloud.com/artist']) {
    assert.throws(() => parsePlaybackUrl(bad));
  }
});

test('search uses regular YouTube search page first and paginates via web continuation', async () => {
  const provider = new YoutubeMetadataProvider({ lang: 'vi', region: 'VN', timeout: 1000, authFile: '' });
  const calls = [];
  provider._htmlSearchPage = async () => ({
    items: [{
      source: 'youtube', id: 'abcdefghijk', title: 'YouTube result one', artists: ['Channel A'], album: null,
      durationSeconds: 100, thumbnail: null, url: 'https://www.youtube.com/watch?v=abcdefghijk', playback: 'youtube'
    }],
    nextToken: 'TOKEN1'
  });
  provider.publicClient = async () => ({
    actions: {
      execute: async (endpoint, body) => {
        calls.push({ endpoint, body });
        const videoId = body.continuation === 'TOKEN1' ? 'lmnopqrstuv' : 'qrstuvwxyz0';
        const data = {
          contents: [{
            videoRenderer: {
              videoId,
              title: { simpleText: body.continuation === 'TOKEN1' ? 'YouTube result two' : 'YouTube result three' },
              ownerText: { runs: [{ text: 'Channel B' }] },
              lengthText: { simpleText: '2:05' },
              thumbnail: { thumbnails: [{ url: 'https://example.com/t.jpg' }] }
            }
          }]
        };
        if (body.continuation === 'TOKEN1') {
          data.continuationItemRenderer = { continuationEndpoint: { continuationCommand: { token: 'TOKEN2' } } };
        }
        return { success: true, data };
      }
    }
  });
  const page = await provider.searchPage('lofi', 2, null);
  assert.equal(page.items.length, 2);
  assert.equal(page.items[0].id, 'abcdefghijk');
  assert.equal(page.items[1].id, 'lmnopqrstuv');
  assert.equal(page.items[1].title, 'YouTube result two');
  assert.equal(page.hasMore, true);
  assert.equal(typeof page.nextCursor, 'string');
  assert.deepEqual(calls[0], { endpoint: '/search', body: { continuation: 'TOKEN1', client: 'WEB' } });
  const next = await provider.searchPage('lofi', 2, page.nextCursor);
  assert.equal(next.items.length, 1);
  assert.equal(next.items[0].id, 'qrstuvwxyz0');
  assert.equal(next.nextCursor, null);
  assert.equal(next.hasMore, false);
  assert.equal(calls[1].body.continuation, 'TOKEN2');
  assert.equal(searchContinuationFromData({ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'TOKEN_X' } } } }), 'TOKEN_X');
});

test('HTML search results detect live videos', () => {
  const payload = { contents: { itemSectionRenderer: { contents: [{ videoRenderer: {
    videoId: 'abcdefghijk', title: { simpleText: 'Live now' },
    ownerText: { runs: [{ text: 'Channel' }] },
    lengthText: { simpleText: 'TRỰC TIẾP' },
    badges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_LIVE_NOW' } }],
    thumbnail: { thumbnails: [{ url: 'https://example.com/live.jpg' }] }
  } }] } } };
  const html = `<script>var ytInitialData = ${JSON.stringify(payload)};<\/script>`;
  const items = normalizeHtmlSearchResults(html, 5);
  assert.equal(items.length, 1);
  assert.equal(items[0].isLive, true);
  assert.equal(items[0].durationSeconds, null);
});

test('YouTube TV personalized shelves parse titles, tiles, artists and history grid', () => {
  const tile = (id, title, artist, duration, extra = {}) => ({
    tileRenderer: {
      metadata: { tileMetadataRenderer: { title: { simpleText: title }, lines: [
        { lineRenderer: { items: [{ lineItemRenderer: { text: { runs: [{ text: artist }] } } }] } },
        { lineRenderer: { items: [{ lineItemRenderer: { text: { simpleText: '274 N lượt xem' } } }] } }
      ] } },
      header: { tileHeaderRenderer: {
        thumbnail: { thumbnails: [{ url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, width: 480, height: 360 }] },
        thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { text: { simpleText: duration } } }]
      } },
      onSelectCommand: { watchEndpoint: { videoId: id } },
      ...extra
    }
  });
  const shelf = (title, tiles) => ({
    shelfRenderer: {
      headerRenderer: { shelfHeaderRenderer: { avatarLockup: { avatarLockupRenderer: { title: { runs: [{ text: title }] } } } } },
      content: { horizontalListRenderer: { items: tiles } }
    }
  });
  const whatToWatch = {
    contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: { content: { sectionListRenderer: { contents: [
      shelf('Nghe lại', [tile('abcdefghijk', 'Nghe lại bài cũ', 'Ca sĩ A', '3:05'), tile('abcdefghijk', 'Trùng', 'Ca sĩ A', '1:00')]),
      shelf('Bắt đầu danh sách nhạc kết hợp', [tile('lmnopqrstuv', 'Mix nhạc', 'Ca sĩ B', 'Tuyển tập')])
    ] } } } } } }
  };
  const history = {
    contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: { content: { gridRenderer: { items: [
      tile('qrstuvwxyz0', 'Đã nghe gần đây', 'Ca sĩ C', '2:30'), { tileRenderer: { metadata: { tileMetadataRenderer: { title: { simpleText: 'Channel tile' } } }, onSelectCommand: { browseEndpoint: { browseId: 'UC123' } } } }
    ] } } } } } }
  };
  const sections = normalizeTvPersonalSections(whatToWatch, 'Đề xuất cá nhân', 25);
  assert.deepEqual(sections.map(section => section.title), ['Nghe lại', 'Bắt đầu danh sách nhạc kết hợp']);
  assert.equal(sections[0].items.length, 1);
  assert.equal(sections[0].items[0].title, 'Nghe lại bài cũ');
  assert.deepEqual(sections[0].items[0].artists, ['Ca sĩ A']);
  assert.equal(sections[0].items[0].durationSeconds, 185);
  const parsedShelves = parseTvShelves(whatToWatch, 'Fallback');
  assert.equal(parsedShelves.length, 2);
  assert.equal(parsedShelves[0].title, 'Nghe lại');
  const contTiles = { continuationContents: { horizontalListContinuation: {
    items: [tile('bcdefghijkl', 'Tiếp theo', 'Ca sĩ D', '4:00')],
    continuations: [{ nextContinuationData: { continuation: 'TOKEN_NEXT' } }]
  } } };
  const parsedCont = parseTvContinuation(contTiles);
  assert.equal(parsedCont.rawItems.length, 1);
  assert.equal(parsedCont.nextContinuation, 'TOKEN_NEXT');
  assert.equal(normalizeTvItems(parsedCont.rawItems, 25)[0].title, 'Tiếp theo');
  assert.deepEqual(normalizeTvPersonalSections(history, 'Đã xem gần đây', 25), [{
    title: 'Đã xem gần đây',
    items: [{
      source: 'youtube', id: 'qrstuvwxyz0', title: 'Đã nghe gần đây', artists: ['Ca sĩ C'], album: null,
      durationSeconds: 150, thumbnail: 'https://i.ytimg.com/vi/qrstuvwxyz0/hqdefault.jpg',
      url: 'https://www.youtube.com/watch?v=qrstuvwxyz0', playback: 'youtube'
    }]
  }]);
});

test('provider uses anonymous session for search, suggest and feeds when Gmail session exists', async () => {
  let clientCalled = false;
  const provider = new YoutubeMetadataProvider({ lang: 'vi', region: 'VN', timeout: 1000, authFile: '' });
  provider.client = async () => { clientCalled = true; throw new Error('signed-in WEB request 400'); };
  const song = { item_type: 'song', id: 'abcdefghijk', title: 'Song', artists: [{ name: 'A' }], duration: { seconds: 60 }, thumbnails: [{ url: 'https://example.com/t.jpg' }] };
  const feedItem = { item_type: 'video', id: 'lmnopqrstuv', title: 'Feed', author: { name: 'B' }, duration: { text: '3:00' } };
  provider.publicClient = async () => ({
    music: {
      search: async () => ({ contents: [{ contents: [song] }], has_continuation: false }),
      getSearchSuggestions: async () => [{ contents: [{ suggestion: 'lofi chill' }] }],
      getExplore: async () => ({ sections: [{ header: { title: { toString: () => 'Thịnh hành' } }, contents: [feedItem] }] }),
      getHomeFeed: async () => ({ sections: [] })
    }
  });
  // Force the YouTube Music fallback path to verify it still uses the anonymous session.
  provider._htmlSearchPage = async () => ({ items: [], nextToken: null });
  provider._htmlTopicItems = async topic => [{ id: 'lmnopqrstuv', title: topic.title, artists: ['X'], album: null, durationSeconds: 120, thumbnail: null, url: 'https://www.youtube.com/watch?v=lmnopqrstuv', playback: 'youtube' }];
  const page = await provider.searchPage('lofi', 20, null);
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].title, 'Song');
  assert.equal(page.hasMore, false);
  assert.deepEqual(await provider.suggest('lofi', 5), ['lofi chill']);
  const firstResult = await provider.recommendations(25);
  const sections = firstResult.sections;
  assert.equal(firstResult.nextCursor, 'more-1');
  assert.ok(sections.some(section => section.source === 'explore'));
  assert.ok(sections.some(section => section.source === 'interest'));
  const extra = await provider.recommendations(25, 'more-1');
  assert.equal(extra.sections.length, 6);
  assert.equal(extra.nextCursor, 'more-2');
  assert.equal(typeof extra.sections[0].nextCursor, 'string');
  provider._htmlSearch = async () => [];
  const more = await provider.moreRecommendations(extra.sections[0].nextCursor);
  assert.ok(Array.isArray(more.items));
  assert.equal(clientCalled, false);
});

test('HTML search fallback extracts video results from ytInitialData', () => {
  const payload = {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [{ itemSectionRenderer: { contents: [
              { videoRenderer: {
                videoId: 'abcdefghijk',
                title: { runs: [{ text: 'Lofi chill test' }] },
                ownerText: { runs: [{ text: 'Test Channel' }] },
                lengthText: { simpleText: '3:05' },
                thumbnail: { thumbnails: [{ url: 'https://example.com/thumb.jpg', width: 360 }] }
              } },
              { videoRenderer: { videoId: 'bad', title: { simpleText: 'Ignored' } } }
            ] } }]
          }
        }
      }
    }
  };
  const html = `<html><script>var ytInitialData = ${JSON.stringify(payload)};<\/script></html>`;
  const items = normalizeHtmlSearchResults(html, 10);
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'abcdefghijk');
  assert.equal(items[0].title, 'Lofi chill test');
  assert.deepEqual(items[0].artists, ['Test Channel']);
  assert.equal(items[0].durationSeconds, 185);
  assert.equal(items[0].thumbnail, 'https://example.com/thumb.jpg');
  assert.equal(items[0].playback, 'youtube');
  assert.deepEqual(normalizeHtmlSearchResults('<html>blocked</html>', 10), []);
});

test('playable URI accepts local, YouTube and SoundCloud URIs only', () => {
  assert.equal(playableUri(sampleUri), sampleUri);
  assert.equal(playableUri('youtube:video:abcdefghijk'), 'youtube:video:abcdefghijk');
  const titled = 'youtube:video/' + encodeURIComponent('Bài hát thử') + '.abcdefghijk';
  assert.equal(playableUri(titled), titled);
  const withMeta = youtubeTrackUri('abcdefghijk', 'Bài hát thử', { durationSeconds: 185, artists: ['Ca sĩ A'] });
  assert.match(withMeta, /^youtube:video\/.*abcdefghijk\?length=185000&artist=Ca\+s%C4%A9\+A$/);
  assert.equal(playableUri(withMeta), withMeta);
  const soundcloud = soundCloudUri('https://soundcloud.com/artist/track-name');
  assert.equal(soundcloud.startsWith('soundcloud:track:'), true);
  assert.equal(playableUri(soundcloud), soundcloud);
  for (const invalid of ['https://www.youtube.com/watch?v=abcdefghijk','youtube:playlist:abcdefghijk','youtube:video:short','youtube:video/abc.123','soundcloud:track:short','soundcloud:track:https://evil.test/x']) {
    assert.throws(() => playableUri(invalid));
  }
});

test('SoundCloud track normalization builds playable URI and skips non-streamable tracks', () => {
  const uri = soundCloudUri('https://soundcloud.com/artist/track-name');
  const item = normalizeSoundCloudTrack({
    id: 12345, title: 'SoundCloud sample', duration: 185500, streamable: true,
    permalink_url: 'https://soundcloud.com/artist/track-name',
    artwork_url: 'https://i1.sndcdn.com/artworks-abc-large.jpg',
    user: { username: 'Artist SC' }
  });
  assert.equal(item.source, 'soundcloud');
  assert.equal(item.playback, 'soundcloud');
  assert.equal(item.uri, uri);
  assert.equal(item.id, '12345');
  assert.deepEqual(item.artists, ['Artist SC']);
  assert.equal(item.durationSeconds, 186);
  assert.equal(item.thumbnail, 'https://i1.sndcdn.com/artworks-abc-t500x500.jpg');
  assert.equal(normalizeSoundCloudTrack({ id: 1, title: 'Blocked', permalink_url: 'https://soundcloud.com/a/b', streamable: false }), null);
  assert.equal(normalizeSoundCloudTrack({ id: 2, title: 'Bad URL', permalink_url: 'https://evil.test/a', streamable: true }), null);
});

test('HTTP integration: search, suggest, queue, controls, options and validation without auth', async t => {
  const calls = [];
  const provider = {
    search: async q => [{ title:q }],
    suggest: async q => [q+' music'],
    recommendations: async () => [{ id: 'explore-1', title: 'Thịnh hành', source: 'explore', items: [{ id: 'abcdefghijk', title: 'Trending song', artists: ['A'], durationSeconds: 123, thumbnail: null, url: 'https://www.youtube.com/watch?v=abcdefghijk', playback: 'youtube' }] }],
    playlist: async (playlistId) => playlistId === 'RDabcdefghijk'
      ? { playlistId, items: [
        { source: 'youtube', id: 'abcdefghijk', title: 'Playlist song A', artists: ['A'], durationSeconds: 120, thumbnail: null, url: 'https://www.youtube.com/watch?v=abcdefghijk', playback: 'youtube' },
        { source: 'youtube', id: 'lmnopqrstuv', title: 'Playlist song B', artists: ['B'], durationSeconds: 180, thumbnail: null, url: 'https://www.youtube.com/watch?v=lmnopqrstuv', playback: 'youtube' }
      ] }
      : { playlistId, items: [] },
    video: async videoId => ({
      source: 'youtube', id: videoId, title: 'URL video', artists: ['Channel URL'], album: null,
      durationSeconds: 321, thumbnail: 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg',
      url: 'https://www.youtube.com/watch?v=' + videoId, playback: 'youtube'
    }),
    authStatus: () => ({ connected: false, pending: null, error: null }),
    startDeviceAuth: async () => ({ connected: false, pending: { verificationUrl: 'https://www.google.com/device', userCode: 'ABCD-EFGH' }, error: null }),
    logout: async () => ({ connected: false, pending: null, error: null })
  };
  const search = new SearchService(provider,config);
  const mopidy = {
    rpc: async (method,params) => {
      calls.push({method,params});
      if(method === 'core.library.lookup') return {[sampleUri]: [{uri:sampleUri}], 'youtube:video:abcdefghijk': [{uri:'youtube:video:abcdefghijk'}]};
      if(method === 'core.tracklist.add') return (params?.uris || []).map((uri, index) => ({tlid: 7 + index, track: {uri}}));
      if(method.startsWith('core.tracklist.get_')) return false;
      return true;
    },
    status: async () => ({state:'stopped'})
  };
  const eqBands = Array(10).fill(0);
  const eq = {
    status: async () => ({ available: true, bands: [...eqBands], min: -12, max: 12, frequencies: [29,59,119,237,474,947,1889,3770,7523,15011] }),
    setBands: async bands => { eqBands.splice(0, eqBands.length, ...bands); return eq.status(); }
  };
  const history = new HistoryStore('');
  const soundcloudSearch = {
    requestPage: async (q, limit, cursor) => ({
      items: [{ source: 'soundcloud', id: '98765', uri: soundCloudUri('https://soundcloud.com/artist/sc-track'), title: 'SC song', artists: ['SC Artist'], album: null, durationSeconds: 180, thumbnail: null, url: 'https://soundcloud.com/artist/sc-track', playback: 'soundcloud' }],
      nextCursor: null, hasMore: false, cache: 'MISS'
    }),
    resolveUrl: async () => ({
      source: 'soundcloud', id: '98765', uri: soundCloudUri('https://soundcloud.com/artist/sc-track'), title: 'SC song',
      artists: ['SC Artist'], album: null, durationSeconds: 180, thumbnail: null,
      url: 'https://soundcloud.com/artist/sc-track', playback: 'soundcloud'
    })
  };
  const app = createApp({config,search,soundcloudSearch,mopidy,eq,history});
  t.after(() => app.close());
  assert.equal((await app.inject('/healthz')).statusCode,200);
  const request = url => app.inject(url);
  const first = await request('/api/v1/search?q=abc'); assert.equal(first.statusCode,200);
  assert.equal(first.headers['x-cache'],'MISS');
  assert.equal(first.json().hasMore, false);
  assert.equal(first.json().nextCursor, null);
  const hit = await request('/api/v1/search?q=abc'); assert.equal(hit.headers['x-cache'],'HIT');
  assert.equal((await request('/api/v1/search?q=abc&cursor=bad')).statusCode,400);
  assert.equal((await request('/api/v1/search?q=a')).statusCode,400);
  assert.equal((await request('/api/v1/search?q=abc&limit=26')).statusCode,400);
  assert.deepEqual((await request('/api/v1/suggest?q=abc')).json().items,['abc music']);
  const write = (method,url,payload) => app.inject({method,url,payload});
  assert.equal((await write('POST','/api/v1/queue',{uri:'https://example.com/music'})).statusCode,400);
  assert.equal((await write('POST','/api/v1/queue',{uri:sampleUri})).statusCode,201);
  assert.equal(calls.at(-1).method,'core.tracklist.add');
  assert.equal((await write('POST','/api/v1/queue',{uri:'youtube:video:abcdefghijk'})).statusCode,201);
  assert.deepEqual(calls.at(-2).params,{uris:['youtube:video:abcdefghijk']});
  assert.equal((await write('PUT','/api/v1/player/volume',{volume:101})).statusCode,400);
  assert.equal((await write('PUT','/api/v1/player/volume',{volume:40})).statusCode,200);
  assert.equal(calls.at(-1).params.volume,40);
  assert.equal((await write('POST','/api/v1/player/play',{})).statusCode,200);
  assert.equal((await write('POST','/api/v1/player/play',{uri:'youtube:video:abcdefghijk'})).statusCode,200);
  assert.equal(calls.at(-2).method,'core.tracklist.add');
  assert.deepEqual(calls.at(-1).params,{tlid:7});
  const playlistPlay = await write('POST','/api/v1/player/play-playlist',{playlistId:'RDabcdefghijk',videoId:'abcdefghijk',title:'Mix test'});
  assert.equal(playlistPlay.statusCode,200);
  const playlistBody = playlistPlay.json();
  assert.equal(playlistBody.fallback,false);
  assert.equal(playlistBody.count,2);
  assert.deepEqual(playlistBody.items.map(item => item.id),['abcdefghijk','lmnopqrstuv']);
  assert.equal(calls.at(-2).method,'core.tracklist.add');
  assert.equal(calls.at(-2).params.uris.length,2);
  assert.match(calls.at(-2).params.uris[0],/^youtube:video\/.*abcdefghijk\?length=120000&artist=A$/);
  assert.equal(calls.at(-1).method,'core.playback.play');
  assert.deepEqual(calls.at(-1).params,{tlid:7});
  const fallbackPlay = await write('POST','/api/v1/player/play-playlist',{playlistId:'RDzzzzzzzzzzz',videoId:'qrstuvwxyz0',title:'Fallback song'});
  assert.equal(fallbackPlay.statusCode,200);
  assert.equal(fallbackPlay.json().fallback,true);
  const fallbackAdd = calls.filter(call => call.method === 'core.tracklist.add').at(-1);
  assert.equal(fallbackAdd.params.uris.length,1);
  assert.match(fallbackAdd.params.uris[0],/qrstuvwxyz0$/);
  const playlistInfo = await request('/api/v1/playlists/RDabcdefghijk?videoId=abcdefghijk&params=OALAAQE%3D');
  assert.equal(playlistInfo.statusCode,200);
  assert.equal(playlistInfo.json().count,2);
  assert.deepEqual(playlistInfo.json().items.map(item => item.id),['abcdefghijk','lmnopqrstuv']);
  assert.equal((await request('/api/v1/playlists/RDabcdefghijk?videoId=bad')).statusCode,400);
  const videoUrlPlay = await write('POST','/api/v1/player/play-url',{url:'https://youtu.be/abcdefghijk'});
  assert.equal(videoUrlPlay.statusCode,200);
  assert.equal(videoUrlPlay.json().kind,'video');
  assert.equal(videoUrlPlay.json().count,1);
  assert.equal(videoUrlPlay.json().first.title,'URL video');
  assert.equal((await write('POST','/api/v1/player/play-url',{url:'https://www.youtube.com/playlist?list=RDabcdefghijk'})).statusCode,200);
  const playlistUrlPlay = await write('POST','/api/v1/player/play-url',{url:'https://www.youtube.com/playlist?list=RDabcdefghijk'});
  assert.equal(playlistUrlPlay.json().kind,'playlist');
  assert.equal(playlistUrlPlay.json().count,2);
  const soundcloudUrlPlay = await write('POST','/api/v1/player/play-url',{url:'https://soundcloud.com/artist/sc-track'});
  assert.equal(soundcloudUrlPlay.statusCode,200);
  assert.equal(soundcloudUrlPlay.json().kind,'soundcloud');
  assert.equal(soundcloudUrlPlay.json().first.title,'SC song');
  assert.equal((await write('POST','/api/v1/player/play-url',{url:'https://example.com/song'})).statusCode,400);
  assert.equal((await write('DELETE','/api/v1/queue/12')).statusCode,200);
  assert.deepEqual(calls.at(-1).params,{criteria:{tlid:[12]}});
  const options = await request('/api/v1/queue/options');
  assert.equal(options.statusCode,200);
  assert.deepEqual(options.json(),{repeat:false,random:false,consume:false});
  assert.equal((await write('PUT','/api/v1/queue/options',{repeat:true,random:false})).statusCode,200);
  assert.equal(calls.at(-1).method,'core.tracklist.set_random');
  const rec = await request('/api/v1/recommendations');
  assert.equal(rec.statusCode,200);
  assert.equal(rec.headers['x-cache'],'MISS');
  assert.equal(rec.json().sections[0].title,'Thịnh hành');
  assert.equal((await request('/api/v1/recommendations')).headers['x-cache'],'HIT');
  const auth = await request('/api/v1/youtube/auth');
  assert.equal(auth.statusCode,200);
  assert.equal(auth.json().connected,false);
  const start = await write('POST','/api/v1/youtube/auth/start');
  assert.equal(start.statusCode,200);
  assert.equal(start.json().pending.userCode,'ABCD-EFGH');
  const logout = await write('POST','/api/v1/youtube/auth/logout');
  assert.equal(logout.statusCode,200);
  assert.equal(logout.json().connected,false);
  const eqStatus = await request('/api/v1/player/eq');
  assert.equal(eqStatus.statusCode,200);
  assert.equal(eqStatus.json().available,true);
  assert.deepEqual(eqStatus.json().bands,Array(10).fill(0));
  const eqUpdate = await write('PUT','/api/v1/player/eq',{bands:[1,2,3,4,5,6,7,8,9,10]});
  assert.equal(eqUpdate.statusCode,200);
  assert.deepEqual(eqUpdate.json().bands,[1,2,3,4,5,6,7,8,9,10]);
  assert.equal((await write('PUT','/api/v1/player/eq',{bands:[1,2]})).statusCode,400);
  assert.equal((await write('PUT','/api/v1/player/eq',{bands:[...Array(9).fill(0),13]})).statusCode,400);
  const historyRes = await request('/api/v1/history');
  assert.equal(historyRes.statusCode,200);
  assert.ok(historyRes.json().searches.some(item => item.query === 'abc'));
  assert.equal(history.snapshot().searches.filter(item => item.query === 'abc').length,1);
  const played = await write('POST','/api/v1/history/played',{uri:'youtube:video:abcdefghijk',title:'Trending song',artists:['A'],durationSeconds:123});
  assert.equal(played.statusCode,200);
  assert.equal(played.json().played[0].uri,'youtube:video:abcdefghijk');
  assert.equal(played.json().played[0].source,'youtube');
  assert.equal(played.json().played[0].thumbnail,'https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg');
  assert.equal((await write('DELETE','/api/v1/history/played')).json().played.length,0);
  assert.equal((await write('DELETE','/api/v1/history/search')).json().searches.length,0);
  const scSearch = await request('/api/v1/search?q=soundcloud&source=soundcloud');
  assert.equal(scSearch.statusCode,200);
  assert.equal(scSearch.json().source,'soundcloud');
  assert.equal(scSearch.json().items[0].playback,'soundcloud');
  assert.ok(history.snapshot().searches.some(item => item.query === 'soundcloud' && item.source === 'soundcloud'));
});

test('Mopidy actual HTTP adapter passes RPC format to a local mock', async t => {
  const server = createServer(async (req,res) => {
    let body=''; for await (const chunk of req) body += chunk;
    const data=JSON.parse(body);
    assert.equal(req.url,'/mopidy/rpc');
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify({jsonrpc:'2.0',id:data.id,result:data.method}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const client=new MopidyClient('http://127.0.0.1:'+server.address().port);
  assert.equal(await client.rpc('core.get_version'),'core.get_version');
});

test('history store persists searches and played tracks with dedupe', async t => {
  const file = path.join(os.tmpdir(), `pao-history-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
  t.after(() => { try { unlinkSync(file); } catch { /* ignore */ } });
  const store = new HistoryStore(file);
  await store.addSearch(' lofi  chill ');
  await store.addSearch('LOFI CHILL');
  assert.equal(store.snapshot().searches.length, 1);
  assert.equal(store.snapshot().searches[0].query, 'lofi chill');
  await store.addPlayed({ uri: 'local:track:music%20sample.wav', name: 'Local sample', artists: [{ name: 'Artist A' }], length: 125000 });
  await store.addPlayed({ uri: 'youtube:video:abcdefghijk', name: 'YT sample', artists: [{ name: 'Artist B' }], durationSeconds: 200 });
  await store.addPlayed({ uri: soundCloudUri('https://soundcloud.com/artist/sc-track'), name: 'SC sample', artists: [{ name: 'Artist SC' }], durationSeconds: 180 });
  let snap = store.snapshot();
  assert.equal(snap.played.length, 3);
  assert.equal(snap.played[0].source, 'soundcloud');
  assert.equal(snap.played[0].url, 'https://soundcloud.com/artist/sc-track');
  assert.equal(snap.played[0].id, 'https://soundcloud.com/artist/sc-track');
  assert.equal(snap.played[1].source, 'youtube');
  assert.equal(snap.played[1].thumbnail, 'https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg');
  assert.equal(snap.played[2].source, 'local');
  assert.equal(snap.played[2].durationSeconds, 125);
  const loaded = new HistoryStore(file);
  snap = loaded.snapshot();
  assert.equal(snap.searches[0].query, 'lofi chill');
  assert.equal(snap.played.length, 3);
  assert.deepEqual(snap.played[1].artists, ['Artist B']);
  assert.equal((await loaded.clearPlayed()).played.length, 0);
  assert.equal((await loaded.clearSearches()).searches.length, 0);
});

test('Mopidy equalizer HTTP client reads and updates 10 bands', async t => {
  let stored = Array(10).fill(0);
  const server = createServer(async (req,res) => {
    let body=''; for await (const chunk of req) body += chunk;
    assert.equal(req.url, '/eq');
    res.setHeader('content-type','application/json');
    if (req.method === 'PUT') {
      const data = JSON.parse(body);
      assert.equal(data.bands.length, 10);
      stored = data.bands;
    }
    res.end(JSON.stringify({ available: true, bands: stored, min: -12, max: 12, frequencies: [29,59,119,237,474,947,1889,3770,7523,15011] }));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const eq = new MopidyEqClient('http://127.0.0.1:'+server.address().port);
  assert.deepEqual((await eq.status()).bands, Array(10).fill(0));
  const next = [5,4,3,2,1,0,-1,-2,-3,-4];
  assert.deepEqual((await eq.setBands(next)).bands, next);
});
