import test from 'node:test';
import assert from 'node:assert/strict';
import { LruTtl } from '../src/cache.js';
import { SearchService } from '../src/search-service.js';
import { YoutubeMetadataProvider, normalizeMusicResults, normalizeSuggestions } from '../src/youtube.js';
import { createApp } from '../src/app.js';
import { localUri, MopidyClient } from '../src/mopidy.js';
import { createServer } from 'node:http';
const config = { token: 'test-only-token-1234567890123456', maxEntries: 4, searchTtl: 1000, suggestTtl: 100, concurrency: 2 };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const headers = { authorization: 'Bearer ' + config.token };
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

test('HTTP integration: auth, search, suggest, queue, controls and validation', async t => {
  const calls = [];
  const provider = { search: async q => [{ title:q }], suggest: async q => [q+' music'] };
  const search = new SearchService(provider,config);
  const mopidy = {
    rpc: async (method,params) => {
      calls.push({method,params});
      if(method === 'core.library.lookup') return {[sampleUri]: [{uri:sampleUri}]};
      return true;
    },
    status: async () => ({state:'stopped'})
  };
  const app = createApp({config,search,mopidy});
  t.after(() => app.close());
  assert.equal((await app.inject('/healthz')).statusCode,200);
  assert.equal((await app.inject('/api/v1/search?q=abc')).statusCode,401);
  const request = url => app.inject({url,headers});
  const first = await request('/api/v1/search?q=abc'); assert.equal(first.statusCode,200);
  assert.equal(first.headers['x-cache'],'MISS');
  const hit = await request('/api/v1/search?q=abc'); assert.equal(hit.headers['x-cache'],'HIT');
  assert.equal((await request('/api/v1/search?q=a')).statusCode,400);
  assert.equal((await request('/api/v1/search?q=abc&limit=26')).statusCode,400);
  assert.deepEqual((await request('/api/v1/suggest?q=abc')).json().items,['abc music']);
  const write = (method,url,payload) => app.inject({method,url,headers,payload});
  assert.equal((await write('POST','/api/v1/queue',{uri:'https://example.com/music'})).statusCode,400);
  assert.equal((await write('POST','/api/v1/queue',{uri:sampleUri})).statusCode,201);
  assert.equal(calls.at(-1).method,'core.tracklist.add');
  assert.equal((await write('PUT','/api/v1/player/volume',{volume:101})).statusCode,400);
  assert.equal((await write('PUT','/api/v1/player/volume',{volume:40})).statusCode,200);
  assert.equal(calls.at(-1).params.volume,40);
  assert.equal((await write('POST','/api/v1/player/play',{})).statusCode,200);
  assert.equal((await write('DELETE','/api/v1/queue/12')).statusCode,200);
  assert.deepEqual(calls.at(-1).params,{criteria:{tlid:[12]}});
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

test('Web UI session auth, HttpOnly cookie, CSRF protection, logout and queue options', async t => {
  const provider = { search: async q => [{ title: q }], suggest: async q => [q + ' music'] };
  const search = new SearchService(provider, config);
  const mopidy = {
    rpc: async (method, params) => {
      if (method === 'core.library.lookup') return { [sampleUri]: [{ uri: sampleUri }] };
      if (method.startsWith('core.tracklist.get_')) return false;
      return true;
    },
    status: async () => ({ state: 'stopped', track: null, positionMs: 0, volume: 50 })
  };
  const app = createApp({ config, search, mopidy });
  t.after(() => app.close());

  assert.equal((await app.inject('/api/v1/session')).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/login', payload: { token: 'wrong-token' } })).statusCode, 401);

  const login = await app.inject({ method: 'POST', url: '/api/v1/login', payload: { token: config.token } });
  assert.equal(login.statusCode, 200);
  const setCookie = login.headers['set-cookie'];
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  const cookie = setCookie.split(';')[0];

  const session = await app.inject({ url: '/api/v1/session', headers: { cookie } });
  assert.equal(session.statusCode, 200);
  assert.equal(session.json().authenticated, true);

  assert.equal((await app.inject({ url: '/api/v1/search?q=abc', headers: { cookie } })).statusCode, 200);
  const options = await app.inject({ url: '/api/v1/queue/options', headers: { cookie } });
  assert.equal(options.statusCode, 200);
  assert.deepEqual(options.json(), { repeat: false, random: false, consume: false });

  const csrf = await app.inject({
    method: 'PUT', url: '/api/v1/player/volume',
    headers: { cookie, origin: 'http://evil.example' }, payload: { volume: 10 }
  });
  assert.equal(csrf.statusCode, 403);

  const volume = await app.inject({
    method: 'PUT', url: '/api/v1/player/volume',
    headers: { cookie }, payload: { volume: 10 }
  });
  assert.equal(volume.statusCode, 200);

  const logout = await app.inject({ method: 'POST', url: '/api/v1/logout', headers: { cookie } });
  assert.equal(logout.statusCode, 200);
  assert.equal((await app.inject({ url: '/api/v1/session', headers: { cookie } })).statusCode, 401);
});
