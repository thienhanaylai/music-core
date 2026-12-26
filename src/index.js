import { loadConfig } from './config.js';
import { YoutubeMetadataProvider } from './youtube.js';
import { SearchService } from './search-service.js';
import { MopidyClient, MopidyEqClient } from './mopidy.js';
import { EventHub } from './events.js';
import { createApp } from './app.js';

const config = loadConfig();
const provider = new YoutubeMetadataProvider(config);
const search = new SearchService(provider, config);
const mopidy = new MopidyClient(config.mopidyUrl);
const eq = new MopidyEqClient(config.eqUrl);
const events = new EventHub(config.mopidyUrl);
const app = createApp({
  config, search, mopidy, eq, events,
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
