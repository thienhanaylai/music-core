import { AppError } from './errors.js';
const YOUTUBE_URI = /^youtube:video(?::[A-Za-z0-9_-]{11}|\/[^?]+\.([A-Za-z0-9_-]{11}))(?:\?[A-Za-z0-9%._~=&+!*'()-]*)?$/;
const SOUNDCLOUD_URI = /^soundcloud:track:[A-Za-z0-9_-]{16,2048}$/;
export function youtubeTrackUri(id, title, item = {}) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(id)) {
    throw new AppError(400, 'BAD_VIDEO_ID', 'YouTube video ID không hợp lệ.');
  }
  const safeTitle = String(title || 'YouTube').replace(/\s+/g, ' ').trim().slice(0, 140) || 'YouTube';
  const params = new URLSearchParams();
  const durationSeconds = Number.isFinite(item?.durationSeconds)
    ? item.durationSeconds
    : (Number.isFinite(item?.length) ? Math.round(item.length / 1000) : null);
  if (Number.isFinite(durationSeconds) && durationSeconds > 0) {
    params.set('length', String(Math.round(durationSeconds * 1000)));
  }
  const artists = Array.isArray(item?.artists)
    ? item.artists.map(artist => (typeof artist === 'string' ? artist : artist?.name || '')).filter(Boolean)
    : [];
  const artistText = artists.join(', ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (artistText) params.set('artist', artistText);
  const query = params.toString();
  return `youtube:video/${encodeURIComponent(safeTitle)}.${id}${query ? '?' + query : ''}`;
}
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
export function playableUri(uri) {
  if (typeof uri !== 'string' || uri.length > 2048) {
    throw new AppError(400, 'UNSUPPORTED_URI', 'Use a local:track: or youtube:video: URI');
  }
  if (uri.startsWith('local:track:')) return localUri(uri);
  if (YOUTUBE_URI.test(uri)) return uri;
  if (SOUNDCLOUD_URI.test(uri)) return uri;
  throw new AppError(400, 'UNSUPPORTED_URI', 'Use a local:track:, youtube:video: or soundcloud:track: URI');
}

export class MopidyClient {
  constructor(url, timeout = 20000) {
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

export class MopidyEqClient {
  constructor(url, timeout = 4000) {
    this.url = new URL(url);
    this.timeout = timeout;
  }
  async request(path, { method = 'GET', body } = {}) {
    let response;
    try {
      response = await fetch(new URL(path, this.url), {
        method,
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeout)
      });
    } catch {
      throw new AppError(502, 'EQ_UNAVAILABLE', 'Không kết nối được bộ equalizer của Mopidy.');
    }
    let data = null;
    try { data = await response.json(); } catch { /* ignore invalid JSON */ }
    if (!response.ok) {
      if (response.status === 400 || response.status === 404) {
        throw new AppError(response.status, data?.error?.code ?? 'EQ_REQUEST_INVALID', data?.error?.message ?? 'Yêu cầu equalizer không hợp lệ.');
      }
      throw new AppError(502, 'EQ_UNAVAILABLE', data?.error?.message || 'Không cập nhật được equalizer Mopidy.');
    }
    return data;
  }
  status() {
    return this.request('/eq');
  }
  setBands(bands) {
    return this.request('/eq', { method: 'PUT', body: { bands } });
  }
}
