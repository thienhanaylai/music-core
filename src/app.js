import Fastify from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { AppError } from './errors.js';
import { normalizeQuery } from './search-service.js';
import { localUri } from './mopidy.js';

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
const tokenMatch = (header, token) => {
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(header.slice(7));
  const expected = Buffer.from(token);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
};

export function createApp({ config, search, mopidy, events, logger = false }) {
  const app = Fastify({ logger, bodyLimit: 16384, requestTimeout: 10000, connectionTimeout: 15000 });
  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Cache-Control', 'no-store');
    if (request.url.split('?')[0] !== '/healthz' && !tokenMatch(request.headers.authorization, config.token)) {
      reply.header('WWW-Authenticate', 'Bearer');
      throw new AppError(401, 'UNAUTHORIZED', 'A valid bearer token is required');
    }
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
  app.put('/api/v1/queue/options', { schema: bodySchema({ repeat: { type: 'boolean' }, random: { type: 'boolean' }, consume: { type: 'boolean' } }, []) },
    async request => {
      await Promise.all(Object.entries(request.body).map(([key, value]) => mopidy.rpc('core.tracklist.set_' + key, { value })));
      return { ok: true };
    });
  return app;
}
