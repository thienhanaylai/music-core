export function formatClock(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const seconds = Math.floor(totalSeconds);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatMs(ms) {
  return Number.isFinite(ms) ? formatClock(ms / 1000) : '0:00';
}

export function trackTitle(track) {
  return track?.name || 'Không rõ tên bài';
}

export function trackArtists(track) {
  if (!track) return 'Không rõ nghệ sĩ';
  if (Array.isArray(track.artists) && track.artists.length) {
    return track.artists.map(a => a?.name || String(a)).filter(Boolean).join(', ');
  }
  return 'Không rõ nghệ sĩ';
}

export function trackDurationMs(track) {
  if (!track) return 0;
  if (Number.isFinite(track.length)) return track.length;
  if (Number.isFinite(track.durationSeconds)) return track.durationSeconds * 1000;
  return 0;
}

export function debounce(fn, delay = 300) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

export async function copyText(text) {
  const value = String(text ?? '');
  if (!value) return false;
  if (window.isSecureContext && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      /* fall back to legacy copy below (also works on LAN HTTP) */
    }
  }
  const area = document.createElement('textarea');
  area.value = value;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '-9999px';
  area.style.opacity = '0';
  area.style.fontSize = '16px';
  const previousFocus = document.activeElement;
  document.body.appendChild(area);
  let copied = false;
  try {
    area.focus({ preventScroll: true });
    area.select();
    area.setSelectionRange(0, value.length);
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    area.remove();
    if (previousFocus && typeof previousFocus.focus === 'function' && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true });
    }
  }
  return copied;
}

export function selectElementText(element) {
  if (!element) return;
  try {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  } catch {
    /* selection unavailable */
  }
}

export function youtubeIdFromUri(uri) {
  if (typeof uri !== 'string' || !uri.startsWith('youtube:video')) return null;
  const base = uri.split('?')[0];
  const match = /^youtube:video(?::([A-Za-z0-9_-]{11})|\/.+\.([A-Za-z0-9_-]{11}))$/.exec(base);
  return match?.[1] || match?.[2] || null;
}

export function sameTrackUri(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const idA = youtubeIdFromUri(a);
  const idB = youtubeIdFromUri(b);
  return Boolean(idA && idB && idA === idB);
}

export function youtubeVideoUri(item) {
  const id = item?.id;
  const title = (item?.title || 'YouTube').replace(/\s+/g, ' ').trim().slice(0, 140) || 'YouTube';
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
  return `youtube:video/${encodeURIComponent(title)}.${id}${query ? '?' + query : ''}`;
}

function base64UrlEncode(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function mediaUri(item) {
  if (typeof item?.uri === 'string' && item.uri.startsWith('soundcloud:track:')) return item.uri;
  if (item?.source === 'soundcloud' || item?.playback === 'soundcloud') {
    if (typeof item?.url === 'string' && item.url.startsWith('https://soundcloud.com/')) {
      return 'soundcloud:track:' + base64UrlEncode(item.url);
    }
  }
  return youtubeVideoUri(item);
}
