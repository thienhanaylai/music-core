import { AppError } from './errors.js';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID = /^[A-Za-z0-9_-]{6,80}$/;
const YOUTUBE_HOSTS = new Set([
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com',
  'youtu.be', 'www.youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com'
]);
const SOUNDCLOUD_HOSTS = new Set(['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com', 'on.soundcloud.com']);
const SOUNDCLOUD_RESERVED = new Set([
  'discover', 'stream', 'upload', 'search', 'you', 'settings', 'notifications', 'messages', 'pages', 'tags', 'charts'
]);

export function parsePlaybackUrl(raw) {
  const input = String(raw ?? '').trim();
  if (!input) throw new AppError(400, 'BAD_URL', 'Dán link YouTube hoặc SoundCloud hợp lệ.');
  if (input.length > 2048) throw new AppError(400, 'BAD_URL', 'Link quá dài.');
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    throw new AppError(400, 'BAD_URL', 'Link không hợp lệ.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new AppError(400, 'BAD_URL', 'Chỉ hỗ trợ link http/https.');
  }
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);

  if (YOUTUBE_HOSTS.has(host)) {
    let videoId = '';
    if (host === 'youtu.be' || host === 'www.youtu.be') videoId = parts[0] || '';
    else if (parts[0] === 'watch') videoId = url.searchParams.get('v') || '';
    else if (['shorts', 'live', 'embed'].includes(parts[0])) videoId = parts[1] || '';
    const cleanVideo = VIDEO_ID.test(videoId) ? videoId : '';
    const rawList = url.searchParams.get('list') || '';
    const cleanList = PLAYLIST_ID.test(rawList) ? rawList : '';
    if (cleanList) {
      let seed = cleanVideo;
      if (!seed && cleanList.startsWith('RD') && VIDEO_ID.test(cleanList.slice(2))) seed = cleanList.slice(2);
      return { kind: 'youtube-playlist', playlistId: cleanList, videoId: seed || null, params: null, url: url.toString() };
    }
    if (cleanVideo) {
      return { kind: 'youtube-video', videoId: cleanVideo, url: `https://www.youtube.com/watch?v=${cleanVideo}` };
    }
    throw new AppError(400, 'UNSUPPORTED_URL', 'Link YouTube không chứa video hoặc playlist hợp lệ.');
  }

  if (SOUNDCLOUD_HOSTS.has(host)) {
    if (host === 'on.soundcloud.com') {
      return { kind: 'soundcloud', url: `https://${host}${url.pathname}${url.search}` };
    }
    const first = (parts[0] || '').toLowerCase();
    if (SOUNDCLOUD_RESERVED.has(first) || parts.length < 2) {
      throw new AppError(400, 'UNSUPPORTED_URL', 'Link SoundCloud phải là link bài hát (soundcloud.com/nghệ-sĩ/tên-bài).');
    }
    const pathName = '/' + parts.join('/');
    return { kind: 'soundcloud', url: `https://soundcloud.com${pathName}${url.search}` };
  }

  throw new AppError(400, 'UNSUPPORTED_URL', 'Chỉ hỗ trợ link YouTube (video/playlist) hoặc SoundCloud.');
}
