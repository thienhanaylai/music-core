import logging
import re
import threading
import time
from urllib.parse import unquote

import pykka
import yt_dlp
from mopidy import backend
from mopidy.models import Image, SearchResult, Track

logger = logging.getLogger(__name__)

# Supports youtube:video:<id> and youtube:video/<encoded title>.<id>
_URI_RE = re.compile(
    r"^youtube:video(?::(?P<simple>[A-Za-z0-9_-]{11})|/(?P<title>.+)\.(?P<titled>[A-Za-z0-9_-]{11}))$"
)
_YTDL_OPTS = {
    "quiet": True,
    "no_warnings": True,
    "skip_download": True,
    "noplaylist": True,
    "format": "bestaudio[ext=webm]/bestaudio/best",
    "socket_timeout": 15,
    "retries": 3,
    "cachedir": False,
    "nocheckcertificate": False,
}
_URL_TTL_SECONDS = 1800
_url_lock = threading.Lock()
_url_cache = {}  # video_id -> (audio_url, expires_monotonic)


def _parse_uri(uri):
    match = _URI_RE.match(uri or "")
    if not match:
        return None, None
    video_id = match.group("simple") or match.group("titled")
    title = match.group("title")
    if title:
        try:
            title = unquote(title)
        except Exception:
            pass
        title = title.strip() or None
    return video_id, title


def _extract_audio_url(video_id):
    now = time.monotonic()
    cached = _url_cache.get(video_id)
    if cached and cached[1] > now:
        return cached[0]
    with _url_lock:
        cached = _url_cache.get(video_id)
        if cached and cached[1] > time.monotonic():
            return cached[0]
        url = f"https://www.youtube.com/watch?v={video_id}"
        with yt_dlp.YoutubeDL(_YTDL_OPTS) as ydl:
            info = ydl.extract_info(url, download=False)
        if info.get("entries"):
            entries = [entry for entry in info["entries"] if entry]
            if not entries:
                return None
            info = entries[0]
        audio_url = info.get("url")
        if audio_url:
            _url_cache[video_id] = (audio_url, time.monotonic() + _URL_TTL_SECONDS)
        return audio_url


def _prefetch_audio_url(video_id):
    try:
        _extract_audio_url(video_id)
    except Exception as exc:
        logger.debug("YouTube audio prefetch failed for %s: %s", video_id, exc)


class YouTubeBridgeLibraryProvider(backend.LibraryProvider):
    def __init__(self, backend):
        self._backend = backend

    def search(self, query=None, uris=None, exact=False):
        if not query:
            return None
        return SearchResult(uri="youtube:search", tracks=[])

    def lookup(self, uri):
        video_id, title = _parse_uri(uri)
        if not video_id:
            return []
        cached = _url_cache.get(video_id)
        if not cached or cached[1] <= time.monotonic():
            threading.Thread(target=_prefetch_audio_url, args=(video_id,), daemon=True).start()
        return [Track(uri=uri, name=title or f"YouTube video {video_id}")]

    def get_images(self, uris):
        images = {}
        for uri in uris:
            video_id, _ = _parse_uri(uri)
            if video_id:
                images[uri] = [
                    Image(uri=f"https://i.ytimg.com/vi/{video_id}/mqdefault.jpg")
                ]
        return images

    def get_distinct(self, field, query=None):
        return []

    def refresh(self, uri=None):
        return None


class YouTubeBridgePlaybackProvider(backend.PlaybackProvider):
    def translate_uri(self, uri):
        video_id, _ = _parse_uri(uri)
        if not video_id:
            return None
        try:
            audio_url = _extract_audio_url(video_id)
        except Exception as exc:
            logger.error("YouTube audio resolve failed for %s: %s", video_id, exc)
            return None
        if not audio_url:
            logger.error("YouTube audio resolve returned no URL for %s", video_id)
        return audio_url


class YouTubeBridgeBackend(pykka.ThreadingActor, backend.Backend):
    uri_schemes = ["youtube"]

    def __init__(self, config, audio):
        super().__init__()
        self.uri_schemes = ["youtube"]
        self.library = YouTubeBridgeLibraryProvider(self)
        self.playback = YouTubeBridgePlaybackProvider(audio=audio, backend=self)
        self.playlists = None
