import { AppError } from './errors.js';
export function localUri(uri) {
  if (typeof uri !== 'string' || !uri.startsWith('local:track:') || uri.length > 2048) {
    throw new AppError(400, 'LOCAL_TRACK_REQUIRED', 'Use a local:track: URI from the local library');
  }
  let relative;
  try { relative = decodeURIComponent(uri.slice('local:track:'.length)); }
  catch { throw new AppError(400, 'BAD_URI', 'Invalid track URI'); }
  if (!relative || relative.startsWith('/') || relative.includes('\\') || relative.includes('\0') ||
      relative.split('/').some(part => part === '..' || part === '.')) {
    throw new AppError(400, 'BAD_URI', 'Invalid local track path');
  }
  return uri;
}

export class MopidyClient {
  constructor(url, timeout = 3000) {
    this.url = new URL(url);
    this.timeout = timeout;
    this.id = 0;
  }
  async rpc(method, params = {}) {
    try {
      const response = await fetch(new URL('/mopidy/rpc', this.url), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method, params }),
        signal: AbortSignal.timeout(this.timeout)
      });
      if (!response.ok) throw Error('Bad Mopidy HTTP status');
      const data = await response.json();
      if (data.error || !Object.hasOwn(data, 'result')) throw Error('Mopidy RPC failed');
      return data.result;
    } catch {
      throw new AppError(502, 'MOPIDY_UNAVAILABLE', 'Mopidy request failed; check service and audio configuration');
    }
  }
  async status() {
    const [state, track, positionMs, volume] = await Promise.all([
      this.rpc('core.playback.get_state'), this.rpc('core.playback.get_current_track'),
      this.rpc('core.playback.get_time_position'), this.rpc('core.mixer.get_volume')
    ]);
    return { state, track, positionMs, volume };
  }
}
