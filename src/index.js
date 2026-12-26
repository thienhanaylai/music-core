import { loadConfig } from './config.js';
import { YoutubeMetadataProvider } from './youtube.js';
import { SearchService } from './search-service.js';
import { MopidyClient, MopidyEqClient } from './mopidy.js';
import { EventHub } from './events.js';
import { createApp } from './app.js';
import { HistoryStore } from './history.js';
import { SoundCloudProvider } from './soundcloud.js';

const config = loadConfig();
const provider = new YoutubeMetadataProvider(config);
const search = new SearchService(provider, config);
const soundcloudProvider = new SoundCloudProvider(config);
const soundcloudSearch = new SearchService(soundcloudProvider, config, {
  upstreamCode: 'SOUNDCLOUD_UNAVAILABLE',
  upstreamMessage: 'SoundCloud search is unavailable'
});
const mopidy = new MopidyClient(config.mopidyUrl);
const eq = new MopidyEqClient(config.eqUrl);
const history = new HistoryStore(config.historyFile);
const events = new EventHub(config.mopidyUrl, 8, data => {
  if (data?.event !== 'track_playback_started') return;
  const track = data.tl_track?.track ?? data.track;
  if (!track) return;
  history.addPlayed(track)
    .then(() => events.publish('history_changed', { kind: 'played' }))
    .catch(error => console.warn('[history] could not save played track:', error?.message || error));
});
const app = createApp({
  config, search, soundcloudSearch, mopidy, eq, events, history,
  logger: { level: 'info', serializers: { req: req => ({ method: req.method, url: req.url.split('?')[0] }) } }
});
try {
  await app.listen({ host: config.host, port: config.port });
  // Start session once in background; failures never block the local player.
  provider.client().catch(() => app.log.warn('YouTube session warm-up failed; next search will retry'));
} catch (error) {
  app.log.error(error);
  process.exitCode = 1;
}
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, async () => { events.close(); await app.close(); });
}
