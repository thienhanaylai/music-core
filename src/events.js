import { AppError } from './errors.js';

const ALLOWED = new Set([
  'tracklist_changed', 'playback_state_changed', 'track_playback_started',
  'track_playback_ended', 'track_playback_paused', 'track_playback_resumed',
  'seeked', 'volume_changed', 'mute_changed', 'options_changed'
]);

// One shared upstream WebSocket, bounded downstream SSE connections.
export class EventHub {
  constructor(mopidyUrl, maxClients = 8, onEvent = null) {
    this.url = new URL('/mopidy/ws', mopidyUrl);
    this.url.protocol = this.url.protocol === 'https:' ? 'wss:' : 'ws:';
    this.maxClients = maxClients;
    this.onEvent = onEvent;
    this.clients = new Set();
    this.socket = null;
    this.retry = null;
    this.heartbeat = null;
  }
  publish(event, data) {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const response of this.clients) {
      if (response.destroyed || !response.write(frame)) response.destroy();
    }
  }
  connect() {
    if (this.socket || !this.clients.size) return;
    const socket = new WebSocket(this.url);
    this.socket = socket;
    socket.addEventListener('message', message => {
      try {
        const data = JSON.parse(message.data);
        if (ALLOWED.has(data.event)) {
          this.publish(data.event, data);
          try {
            this.onEvent?.(data);
          } catch (error) {
            console.warn('[events] onEvent handler failed:', error?.message || error);
          }
        }
      } catch { /* malformed upstream event */ }
    });
    socket.addEventListener('open', () => this.publish('connected', { ok: true }));
    socket.addEventListener('error', () => { /* close event handles retry */ });
    socket.addEventListener('close', () => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.clients.size) {
        this.publish('disconnected', { retry: true });
        this.retry = setTimeout(() => { this.retry = null; this.connect(); }, 3000);
        this.retry.unref();
      }
    });
  }
  attach(request, reply) {
    if (this.clients.size >= this.maxClients) throw new AppError(503, 'EVENTS_BUSY', 'Too many event clients');
    reply.hijack();
    const response = reply.raw;
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff'
    });
    response.write('retry: 3000\n\n');
    this.clients.add(response);
    response.on('close', () => {
      this.clients.delete(response);
      if (!this.clients.size) this.disconnect();
    });
    if (!this.heartbeat) {
      this.heartbeat = setInterval(() => this.publish('heartbeat', { timestamp: Date.now() }), 15000);
      this.heartbeat.unref();
    }
    if (!this.retry) this.connect();
  }
  disconnect() {
    clearTimeout(this.retry); this.retry = null;
    clearInterval(this.heartbeat); this.heartbeat = null;
    const socket = this.socket; this.socket = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
  }
  close() {
    for (const response of this.clients) response.end();
    this.clients.clear();
    this.disconnect();
  }
}
