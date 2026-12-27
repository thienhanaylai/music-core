import Fastify from 'fastify';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { AppError } from './errors.js';
import { normalizeQuery } from './search-service.js';
import { localUri, playableUri, youtubeTrackUri } from './mopidy.js';
import { parsePlaybackUrl } from './url-playback.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const ASSET_TYPES = {
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

const querySchema = {
  querystring: {
    type: 'object', required: ['q'],
    properties: {
      q: { type: 'string', minLength: 2, maxLength: 240 },
      limit: { type: 'integer', minimum: 1, maximum: 25, default: 15 },
      cursor: { type: 'string', minLength: 1, maxLength: 4096 },
      source: { type: 'string', enum: ['youtube', 'soundcloud'] }
    }, additionalProperties: false
  }
};
const bodySchema = (properties, required = Object.keys(properties)) => ({
  body: { type: 'object', properties, required, additionalProperties: false }
});

export function createApp({ config, search, soundcloudSearch, mopidy, eq, events, history, logger = false }) {
  const app = Fastify({ logger, bodyLimit: 16384, requestTimeout: 30000, connectionTimeout: 15000 });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Cache-Control', 'no-store');
  });

  app.setErrorHandler((error, request, reply) => {
    const status = error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500;
    if (status >= 500) request.log.warn({ code: error.code, status }, 'request failed');
    if (status === 503) reply.header('Retry-After', '1');
    return reply.code(status).send({
      error: {
        code: error instanceof AppError ? error.code : status === 400 ? 'INVALID_REQUEST' : status === 404 ? 'NOT_FOUND' : 'REQUEST_FAILED',
        message: error instanceof AppError ? error.message : status === 400 ? 'Invalid request parameters or body' : 'Request failed'
      }
    });
  });

  const sendFile = (reply, relativePath, contentType) => {
    let content;
    try {
      content = readFileSync(path.join(PUBLIC_DIR, relativePath));
    } catch {
      throw new AppError(404, 'NOT_FOUND', 'Resource not found');
    }
    reply.header('Content-Type', contentType);
    return reply.send(content);
  };
  for (const route of ['/', '/index.html']) {
    app.get(route, (request, reply) => sendFile(reply, 'index.html', 'text/html; charset=utf-8'));
  }
  for (const [route, [filename, contentType]] of Object.entries({
    '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
    '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
    '/sw.js': ['sw.js', 'application/javascript; charset=utf-8']
  })) {
    app.get(route, (request, reply) => sendFile(reply, filename, contentType));
  }
  const sendNamedAsset = (directory) => (request, reply) => {
    const file = request.params.file;
    if (typeof file !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(file)) {
      throw new AppError(404, 'NOT_FOUND', 'Resource not found');
    }
    const type = ASSET_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    return sendFile(reply, `${directory}/${file}`, type);
  };
  app.get('/assets/:file', sendNamedAsset('assets'));
  app.get('/icons/:file', sendNamedAsset('icons'));

  if (events) {
    app.get('/api/v1/events', (request, reply) => events.attach(request, reply));
    app.addHook('onClose', async () => events.close());
  }
  app.get('/healthz', async () => ({ status: 'ok' }));
  app.get('/api/v1/ready', async () => ({ mopidy: await mopidy.rpc('core.get_version') }));
  app.get('/api/v1/search', { schema: querySchema }, async (request, reply) => {
    const source = request.query.source === 'soundcloud' ? 'soundcloud' : 'youtube';
    const service = source === 'soundcloud' ? soundcloudSearch : search;
    if (!service) throw new AppError(503, 'SOUNDCLOUD_UNAVAILABLE', 'SoundCloud search chưa được cấu hình.');
    const start = performance.now();
    const result = await service.requestPage(request.query.q, request.query.limit, request.query.cursor ?? null);
    const elapsedMs = Number((performance.now() - start).toFixed(3));
    if (history && !request.query.cursor) {
      await history.addSearch(request.query.q, source);
      events?.publish('history_changed', { kind: 'search' });
    }
    reply.header('X-Cache', result.cache);
    reply.header('Server-Timing', `search;dur=${elapsedMs}`);
    return { ...result, source, elapsedMs };
  });
  app.get('/api/v1/suggest', { schema: querySchema }, async (request, reply) => {
    const start = performance.now();
    const result = await search.request('suggest', request.query.q, request.query.limit);
    const elapsedMs = Number((performance.now() - start).toFixed(3));
    reply.header('X-Cache', result.cache);
    reply.header('Server-Timing', `suggest;dur=${elapsedMs}`);
    return { ...result, elapsedMs };
  });
  app.get('/api/v1/youtube/auth', async () => search.authStatus());
  app.post('/api/v1/youtube/auth/start', async () => search.startAuth());
  app.post('/api/v1/youtube/auth/logout', async () => search.logoutAuth());
  app.get('/api/v1/recommendations', {
    schema: {
      querystring: {
        type: 'object',
        properties: {
          cursor: { type: 'string', pattern: '^[a-z0-9-]{1,32}$' }
        },
        additionalProperties: false
      }
    }
  }, async (request, reply) => {
    const start = performance.now();
    const result = await search.recommendations(request.query.cursor ?? null);
    const elapsedMs = Number((performance.now() - start).toFixed(3));
    reply.header('X-Cache', result.cache);
    reply.header('Server-Timing', `recommendations;dur=${elapsedMs}`);
    const personalized = result.sections.some(section => section.source === 'personal');
    return { ...result, personalized, elapsedMs };
  });
  app.get('/api/v1/recommendations/more', {
    schema: {
      querystring: {
        type: 'object',
        required: ['cursor'],
        properties: {
          cursor: { type: 'string', pattern: '^[A-Za-z0-9_-]{8,128}$' }
        },
        additionalProperties: false
      }
    }
  }, async (request, reply) => {
    const start = performance.now();
    const result = await search.moreRecommendations(request.query.cursor);
    const elapsedMs = Number((performance.now() - start).toFixed(3));
    reply.header('Server-Timing', `recommendations-more;dur=${elapsedMs}`);
    return { ...result, elapsedMs };
  });

  app.get('/api/v1/metrics', async () => ({
    search: search.metrics(),
    memory: process.memoryUsage(),
    uptimeSeconds: process.uptime()
  }));
  if (history) {
    app.get('/api/v1/history', async () => history.snapshot());
    app.post('/api/v1/history/played', {
      schema: bodySchema({
        uri: { type: 'string', minLength: 1, maxLength: 2048 },
        title: { type: 'string', maxLength: 300 },
        name: { type: 'string', maxLength: 300 },
        artists: { type: 'array', maxItems: 12, items: { type: 'string', maxLength: 200 } },
        album: { type: 'string', maxLength: 200 },
        durationSeconds: { type: 'number', minimum: 0, maximum: 86400 },
        length: { type: 'number', minimum: 0, maximum: 86400000 },
        thumbnail: { type: 'string', maxLength: 2048 }
      }, ['uri'])
    }, async request => {
      const snapshot = await history.addPlayed(request.body);
      events?.publish('history_changed', { kind: 'played' });
      return snapshot;
    });
    app.delete('/api/v1/history/played', async () => {
      const snapshot = await history.clearPlayed();
      events?.publish('history_changed', { kind: 'played-cleared' });
      return snapshot;
    });
    app.delete('/api/v1/history/search', async () => {
      const snapshot = await history.clearSearches();
      events?.publish('history_changed', { kind: 'search-cleared' });
      return snapshot;
    });
  }
  app.get('/api/v1/library/search', { schema: querySchema }, async request => {
    const results = await mopidy.rpc('core.library.search', {
      query: { any: [normalizeQuery(request.query.q)] }, uris: ['local:']
    });
    const tracks = results.flatMap(result => result.tracks ?? []).filter(track => track.uri?.startsWith('local:track:'));
    return { items: tracks.slice(0, request.query.limit) };
  });
  app.get('/api/v1/player', () => mopidy.status());
  app.get('/api/v1/queue', () => mopidy.rpc('core.tracklist.get_tl_tracks'));
  app.post('/api/v1/queue', { schema: bodySchema({ uri: { type: 'string', maxLength: 2048 } }) },
    async (request, reply) => {
      const uri = playableUri(request.body.uri);
      const matches = await mopidy.rpc('core.library.lookup', { uris: [uri] });
      if (!matches?.[uri]?.length) throw new AppError(404, 'TRACK_NOT_FOUND', 'Track not found in library');
      return reply.code(201).send(await mopidy.rpc('core.tracklist.add', { uris: [uri] }));
    });
  app.delete('/api/v1/queue', () => mopidy.rpc('core.tracklist.clear'));
  app.delete('/api/v1/queue/:tlid', {
    schema: { params: { type: 'object', required: ['tlid'], properties: { tlid: { type: 'integer', minimum: 0 } } } }
  }, request => mopidy.rpc('core.tracklist.remove', { criteria: { tlid: [request.params.tlid] } }));
  app.post('/api/v1/player/play', { schema: bodySchema({ tlid: { type: 'integer', minimum: 0 }, uri: { type: 'string', maxLength: 2048 } }, []) },
    async request => {
      if (request.body.uri !== undefined) {
        const uri = playableUri(request.body.uri);
        // One round-trip to Mopidy: tracklist.add resolves metadata (cached by the
        // backend and reused by translate_uri) then playback starts immediately.
        const added = await mopidy.rpc('core.tracklist.add', { uris: [uri] });
        if (!Array.isArray(added) || added.length === 0) throw new AppError(404, 'TRACK_NOT_FOUND', 'Track not found in library');
        const tlid = added[0]?.tlid;
        await mopidy.rpc('core.playback.play', Number.isInteger(tlid) ? { tlid } : {});
        return added;
      }
      return mopidy.rpc('core.playback.play', request.body.tlid === undefined ? {} : { tlid: request.body.tlid });
    });
  const playPlaylistTracks = async ({ playlistId, videoId = null, params = null, title = null }) => {
    let items = [];
    let resolveError = null;
    try {
      const playlist = await search.playlist(playlistId, videoId, params);
      items = Array.isArray(playlist?.items) ? playlist.items : [];
    } catch (error) {
      resolveError = error;
      console.warn(`[playlist] resolve failed for ${playlistId}: ${error?.message || error}`);
    }
    const uris = [];
    const seen = new Set();
    for (const item of items) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      try {
        const uri = youtubeTrackUri(item.id, item.title, item);
        playableUri(uri);
        uris.push(uri);
      } catch {
        /* skip malformed playlist entry */
      }
      if (uris.length >= 50) break;
    }
    let added = [];
    if (uris.length > 0) {
      try {
        added = await mopidy.rpc('core.tracklist.add', { uris });
      } catch (error) {
        console.warn(`[playlist] queue add failed for ${playlistId}: ${error?.message || error}`);
        added = [];
      }
      if (!Array.isArray(added)) added = [];
    }
    let fallback = false;
    if (added.length === 0) {
      if (!videoId) {
        if (resolveError instanceof AppError) throw resolveError;
        throw new AppError(404, 'PLAYLIST_EMPTY', 'Không tìm thấy bài hát trong playlist này.');
      }
      // Some playlists/mixes fail to resolve or are region-restricted. Fall back to
      // playing at least the selected video instead of leaving playback dead.
      const seedUri = youtubeTrackUri(videoId, title || 'YouTube', {});
      playableUri(seedUri);
      added = await mopidy.rpc('core.tracklist.add', { uris: [seedUri] });
      if (!Array.isArray(added) || added.length === 0) {
        throw new AppError(404, 'TRACK_NOT_FOUND', 'Track not found in library');
      }
      fallback = true;
      uris.length = 0;
      uris.push(seedUri);
      items = [{
        source: 'youtube', id: videoId, title: title || 'YouTube', artists: [], album: null,
        durationSeconds: null, thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${videoId}`, playback: 'youtube'
      }];
    }
    const tlid = added[0]?.tlid;
    await mopidy.rpc('core.playback.play', Number.isInteger(tlid) ? { tlid } : {});
    return {
      playlistId,
      items,
      uris,
      added,
      fallback,
      count: added.length,
      first: items[0] || null
    };
  };

  app.post('/api/v1/player/play-playlist', {
    schema: bodySchema({
      playlistId: { type: 'string', minLength: 6, maxLength: 80 },
      videoId: { type: 'string', pattern: '^[A-Za-z0-9_-]{11}$' },
      params: { type: 'string', maxLength: 200 },
      title: { type: 'string', maxLength: 300 }
    }, ['playlistId', 'videoId'])
  }, request => playPlaylistTracks(request.body));

  app.post('/api/v1/player/play-url', {
    schema: bodySchema({ url: { type: 'string', minLength: 4, maxLength: 2048 } }, ['url'])
  }, async request => {
    const target = parsePlaybackUrl(request.body.url);
    if (target.kind === 'youtube-playlist') {
      const result = await playPlaylistTracks({
        playlistId: target.playlistId,
        videoId: target.videoId,
        params: target.params,
        title: null
      });
      return { kind: 'playlist', ...result };
    }
    let item;
    if (target.kind === 'youtube-video') {
      item = await search.video(target.videoId);
    } else if (target.kind === 'soundcloud') {
      if (!soundcloudSearch) throw new AppError(503, 'SOUNDCLOUD_UNAVAILABLE', 'SoundCloud chưa được cấu hình.');
      item = await soundcloudSearch.resolveUrl(target.url);
    } else {
      throw new AppError(400, 'UNSUPPORTED_URL', 'Link không được hỗ trợ.');
    }
    const uri = target.kind === 'soundcloud' ? item.uri : youtubeTrackUri(item.id, item.title, item);
    playableUri(uri);
    const added = await mopidy.rpc('core.tracklist.add', { uris: [uri] });
    if (!Array.isArray(added) || added.length === 0) {
      throw new AppError(404, 'TRACK_NOT_FOUND', 'Track not found in library');
    }
    const tlid = added[0]?.tlid;
    await mopidy.rpc('core.playback.play', Number.isInteger(tlid) ? { tlid } : {});
    return {
      kind: target.kind === 'soundcloud' ? 'soundcloud' : 'video',
      items: [item],
      uris: [uri],
      added,
      count: added.length,
      first: item
    };
  });
  app.get('/api/v1/playlists/:playlistId', {
    schema: {
      params: {
        type: 'object',
        required: ['playlistId'],
        properties: { playlistId: { type: 'string', minLength: 6, maxLength: 80 } }
      },
      querystring: {
        type: 'object',
        required: ['videoId'],
        properties: {
          videoId: { type: 'string', pattern: '^[A-Za-z0-9_-]{11}$' },
          params: { type: 'string', maxLength: 200 }
        },
        additionalProperties: false
      }
    }
  }, async request => {
    const result = await search.playlist(request.params.playlistId, request.query.videoId, request.query.params ?? null);
    const items = Array.isArray(result?.items) ? result.items : [];
    if (items.length === 0) throw new AppError(404, 'PLAYLIST_EMPTY', 'Playlist này không có bài hát khả dụng.');
    return {
      playlistId: result.playlistId || request.params.playlistId,
      items,
      count: items.length,
      cache: result.cache || 'MISS'
    };
  });
  for (const verb of ['pause', 'resume', 'stop', 'next', 'previous']) {
    app.post('/api/v1/player/' + verb, () => mopidy.rpc('core.playback.' + verb));
  }
  app.put('/api/v1/player/seek', { schema: bodySchema({ positionMs: { type: 'integer', minimum: 0, maximum: 86400000 } }) },
    request => mopidy.rpc('core.playback.seek', { time_position: request.body.positionMs }));
  app.put('/api/v1/player/volume', { schema: bodySchema({ volume: { type: 'integer', minimum: 0, maximum: 100 } }) },
    request => mopidy.rpc('core.mixer.set_volume', { volume: request.body.volume }));
  app.get('/api/v1/player/eq', async () => {
    if (!eq) throw new AppError(503, 'EQ_UNAVAILABLE', 'Equalizer chưa được cấu hình.');
    return eq.status();
  });
  app.put('/api/v1/player/eq', {
    schema: bodySchema({
      bands: {
        type: 'array', minItems: 10, maxItems: 10,
        items: { type: 'number', minimum: -12, maximum: 12 }
      }
    })
  }, async request => {
    if (!eq) throw new AppError(503, 'EQ_UNAVAILABLE', 'Equalizer chưa được cấu hình.');
    return eq.setBands(request.body.bands);
  });
  app.get('/api/v1/queue/options', async () => {
    const [repeat, random, consume] = await Promise.all([
      mopidy.rpc('core.tracklist.get_repeat'),
      mopidy.rpc('core.tracklist.get_random'),
      mopidy.rpc('core.tracklist.get_consume')
    ]);
    return { repeat, random, consume };
  });
  app.put('/api/v1/queue/options', { schema: bodySchema({ repeat: { type: 'boolean' }, random: { type: 'boolean' }, consume: { type: 'boolean' } }, []) },
    async request => {
      await Promise.all(Object.entries(request.body).map(([key, value]) => mopidy.rpc('core.tracklist.set_' + key, { value })));
      return { ok: true };
    });
  return app;
}
