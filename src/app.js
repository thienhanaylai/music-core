import Fastify from 'fastify';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { AppError } from './errors.js';
import { normalizeQuery } from './search-service.js';
import { localUri } from './mopidy.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const PUBLIC_API = new Set(['/', '/index.html', '/favicon.svg', '/healthz', '/api/v1/login']);
const ASSET_TYPES = {
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon'
};
const isPublicPath = pathname => PUBLIC_API.has(pathname) || pathname.startsWith('/assets/');
const SESSION_COOKIE = 'mc_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const querySchema = {
  querystring: {
    type: 'object', required: ['q'],
    properties: {
      q: { type: 'string', minLength: 2, maxLength: 240 },
      limit: { type: 'integer', minimum: 1, maximum: 25, default: 15 }
    }, additionalProperties: false
  }
};
const bodySchema = (properties, required = Object.keys(properties)) => ({
  body: { type: 'object', properties, required, additionalProperties: false }
});
const tokenEquals = (supplied, token) => {
  if (typeof supplied !== 'string') return false;
  const a = Buffer.from(supplied);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
};
const tokenMatch = (header, token) => {
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  return tokenEquals(header.slice(7), token);
};
const parseCookies = header => {
  const cookies = {};
  if (typeof header !== 'string') return cookies;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    cookies[key] = part.slice(index + 1).trim();
  }
  return cookies;
};
const sameOrigin = (origin, host) => {
  if (!origin) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
};

export function createApp({ config, search, mopidy, events, logger = false }) {
  const app = Fastify({ logger, bodyLimit: 16384, requestTimeout: 10000, connectionTimeout: 15000 });
  const sessions = new Map();
  const pruneSessions = () => {
    const now = Date.now();
    for (const [sid, expires] of sessions) if (expires <= now) sessions.delete(sid);
  };

  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Cache-Control', 'no-store');
    const pathname = request.url.split('?')[0];
    if (isPublicPath(pathname)) return;
    if (tokenMatch(request.headers.authorization, config.token)) {
      request.authMethod = 'bearer';
      return;
    }
    const sid = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    const expires = sid ? sessions.get(sid) : undefined;
    if (expires && expires > Date.now()) {
      request.authMethod = 'cookie';
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
          !sameOrigin(request.headers.origin, request.headers.host)) {
        throw new AppError(403, 'CSRF_REJECTED', 'Cross-origin request rejected');
      }
      return;
    }
    if (sid) sessions.delete(sid);
    reply.header('WWW-Authenticate', 'Bearer');
    throw new AppError(401, 'UNAUTHORIZED', 'A valid bearer token is required');
  });

  app.setErrorHandler((error, request, reply) => {
    const status = error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500;
    if (status >= 500) request.log.warn({ code: error.code, status }, 'request failed');
    if (status === 503) reply.header('Retry-After', '1');
    return reply.code(status).send({
      error: {
        code: error instanceof AppError ? error.code : status === 400 || status === 403 ? 'INVALID_REQUEST' : status === 404 ? 'NOT_FOUND' : 'REQUEST_FAILED',
        message: error instanceof AppError ? error.message : status === 400 || status === 403 ? 'Invalid request parameters or body' : 'Request failed'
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
  app.get('/favicon.svg', (request, reply) =>
    sendFile(reply, 'favicon.svg', 'image/svg+xml'));
  app.get('/assets/:file', (request, reply) => {
    const file = request.params.file;
    if (typeof file !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(file)) {
      throw new AppError(404, 'NOT_FOUND', 'Resource not found');
    }
    const type = ASSET_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    return sendFile(reply, `assets/${file}`, type);
  });

  app.post('/api/v1/login', {
    schema: bodySchema({ token: { type: 'string', minLength: 1, maxLength: 256 } })
  }, async (request, reply) => {
    if (!tokenEquals(request.body.token, config.token)) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid API token');
    }
    pruneSessions();
    const sid = randomBytes(32).toString('hex');
    sessions.set(sid, Date.now() + SESSION_TTL_MS);
    reply.header('Set-Cookie', `${SESSION_COOKIE}=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`);
    return { ok: true };
  });
  app.post('/api/v1/logout', async (request, reply) => {
    const sid = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    if (sid) sessions.delete(sid);
    reply.header('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    return { ok: true };
  });
  app.get('/api/v1/session', async request => ({ authenticated: true, method: request.authMethod }));

  if (events) {
    app.get('/api/v1/events', (request, reply) => events.attach(request, reply));
    app.addHook('onClose', async () => events.close());
  }
  app.get('/healthz', async () => ({ status: 'ok' }));
  app.get('/api/v1/ready', async () => ({ mopidy: await mopidy.rpc('core.get_version') }));
  for (const [route, kind] of [['search', 'search'], ['suggest', 'suggest']]) {
    app.get('/api/v1/' + route, { schema: querySchema }, async (request, reply) => {
      const start = performance.now();
      const result = await search.request(kind, request.query.q, request.query.limit);
      const elapsedMs = Number((performance.now() - start).toFixed(3));
      reply.header('X-Cache', result.cache);
      reply.header('Server-Timing', `search;dur=${elapsedMs}`);
      return { ...result, elapsedMs };
    });
  }

  app.get('/api/v1/metrics', async () => ({
    search: search.metrics(),
    memory: process.memoryUsage(),
    uptimeSeconds: process.uptime()
  }));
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
      const uri = localUri(request.body.uri);
      const matches = await mopidy.rpc('core.library.lookup', { uris: [uri] });
      if (!matches?.[uri]?.length) throw new AppError(404, 'TRACK_NOT_FOUND', 'Track not in scanned local library');
      return reply.code(201).send(await mopidy.rpc('core.tracklist.add', { uris: [uri] }));
    });
  app.delete('/api/v1/queue', () => mopidy.rpc('core.tracklist.clear'));
  app.delete('/api/v1/queue/:tlid', {
    schema: { params: { type: 'object', required: ['tlid'], properties: { tlid: { type: 'integer', minimum: 0 } } } }
  }, request => mopidy.rpc('core.tracklist.remove', { criteria: { tlid: [request.params.tlid] } }));
  app.post('/api/v1/player/play', { schema: bodySchema({ tlid: { type: 'integer', minimum: 0 } }, []) },
    request => mopidy.rpc('core.playback.play', request.body.tlid === undefined ? {} : { tlid: request.body.tlid }));
  for (const verb of ['pause', 'resume', 'stop', 'next', 'previous']) {
    app.post('/api/v1/player/' + verb, () => mopidy.rpc('core.playback.' + verb));
  }
  app.put('/api/v1/player/seek', { schema: bodySchema({ positionMs: { type: 'integer', minimum: 0, maximum: 86400000 } }) },
    request => mopidy.rpc('core.playback.seek', { time_position: request.body.positionMs }));
  app.put('/api/v1/player/volume', { schema: bodySchema({ volume: { type: 'integer', minimum: 0, maximum: 100 } }) },
    request => mopidy.rpc('core.mixer.set_volume', { volume: request.body.volume }));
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
