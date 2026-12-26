// Illustrative frontend helper for the internal/local deployment.
// No API token or session auth is required. Deploy only on a trusted LAN
// (or protect with a reverse proxy/firewall if exposed outside the LAN).
export function createMusicApi({ base = '' } = {}) {
  async function request(path, { method = 'GET', body, signal } = {}) {
    const response = await fetch(base + '/api/v1/' + path, {
      method, signal,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error?.message ?? 'Request failed');
    return result;
  }

  return {
    search: (query, signal) => request('search?q=' + encodeURIComponent(query) + '&limit=15', {signal}),
    suggest: (query, signal) => request('suggest?q=' + encodeURIComponent(query) + '&limit=8', {signal}),
    local: (query, signal) => request('library/search?q=' + encodeURIComponent(query), {signal}),
    addLocalTrack: uri => request('queue', {method:'POST',body:{uri}}),
    play: (tlid) => request('player/play', {method:'POST',body:tlid === undefined ? {} : {tlid}}),
    pause: () => request('player/pause', {method:'POST'}),
    volume: volume => request('player/volume', {method:'PUT',body:{volume}}),
    status: () => request('player'),
    queue: () => request('queue')
  };
}

export function createSuggestionHandler(api, onUpdate, onError) {
  let timer, controller;
  return {
    input(value) {
      clearTimeout(timer);
      controller?.abort();
      if (value.trim().length < 2) { onUpdate([]); return; }
      const next = new AbortController();
      controller = next;
      timer = setTimeout(async () => {
        try {
          const result = await api.suggest(value, next.signal);
          if (!next.signal.aborted) onUpdate(result.items);
        } catch (error) { if (!next.signal.aborted) onError(error); }
      }, 300);
    },
    dispose() { clearTimeout(timer); controller?.abort(); }
  };
}
