import base64
import logging
import re
import threading
import time
from urllib.parse import parse_qs, unquote

import pykka
import yt_dlp
from mopidy import backend
from mopidy.models import Artist, Image, SearchResult, Track

logger = logging.getLogger(__name__)

# Supports youtube:video:<id> and youtube:video/<encoded title>.<id>
# with optional metadata query (?length=<ms>&artist=<name>) supplied by the API.
_URI_RE = re.compile(
    r"^youtube:video(?::(?P<simple>[A-Za-z0-9_-]{11})|/(?P<title>[^?]+)\.(?P<titled>[A-Za-z0-9_-]{11}))(?:\?(?P<query>[^#]*))?$"
)
# Supports soundcloud:track:<base64url(permalink_url)>
_SC_URI_RE = re.compile(r"^soundcloud:track:(?P<token>[A-Za-z0-9_-]{16,2048})$")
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
_SC_YTDL_OPTS = {
    **_YTDL_OPTS,
    "format": "bestaudio[protocol^=http]/bestaudio/best",
}
_INFO_TTL_SECONDS = 1800
_info_lock = threading.Lock()
_info_cache = {}  # cache key -> (info dict, expires_monotonic)


def _parse_metadata(query):
    meta = {"length_ms": None, "artist": None}
    if not query:
        return meta
    try:
        params = parse_qs(query, keep_blank_values=False)
        raw_length = (params.get("length") or [None])[0]
        if raw_length and str(raw_length).isdigit():
            length_ms = int(raw_length)
            if 0 < length_ms <= 86_400_000:
                meta["length_ms"] = length_ms
        raw_artist = (params.get("artist") or [None])[0]
        if raw_artist:
            artist = str(raw_artist).strip()
            if artist:
                meta["artist"] = artist[:200]
    except Exception:
        pass
    return meta


def _parse_uri(uri):
    match = _URI_RE.match(uri or "")
    if not match:
        return None, None, {"length_ms": None, "artist": None}
    video_id = match.group("simple") or match.group("titled")
    title = match.group("title")
    if title:
        try:
            title = unquote(title)
        except Exception:
            pass
        title = title.strip() or None
    return video_id, title, _parse_metadata(match.group("query"))


def _decode_soundcloud_uri(uri):
    match = _SC_URI_RE.match(uri or "")
    if not match:
        return None
    token = match.group("token")
    try:
        padded = token + "=" * (-len(token) % 4)
        url = base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8")
    except Exception:
        return None
    if not url.startswith("https://soundcloud.com/") or len(url) > 2048:
        return None
    return url


def _get_cached_media_info(cache_key):
    cached = _info_cache.get(cache_key)
    if cached and cached[1] > time.monotonic():
        return cached[0]
    return None


def _extract_media_info(cache_key, source_url, ytdl_opts):
    now = time.monotonic()
    cached = _info_cache.get(cache_key)
    if cached and cached[1] > now:
        return cached[0]
    with _info_lock:
        cached = _info_cache.get(cache_key)
        if cached and cached[1] > time.monotonic():
            return cached[0]
        with yt_dlp.YoutubeDL(ytdl_opts) as ydl:
            info = ydl.extract_info(source_url, download=False)
        if info.get("entries"):
            entries = [entry for entry in info["entries"] if entry]
            if not entries:
                return None
            info = entries[0]
        audio_url = info.get("url")
        if not audio_url:
            formats = [
                fmt for fmt in (info.get("formats") or [])
                if fmt.get("url") and fmt.get("vcodec") in (None, "none")
            ]
            if formats:
                audio_url = formats[-1].get("url")
        if not audio_url:
            return None
        result = {
            "url": audio_url,
            "title": info.get("title"),
            "uploader": info.get("uploader") or info.get("channel") or info.get("creator"),
            "duration": info.get("duration"),
            "thumbnail": info.get("thumbnail"),
        }
        _info_cache[cache_key] = (result, time.monotonic() + _INFO_TTL_SECONDS)
        return result


def _extract_audio_info(video_id):
    return _extract_media_info(
        f"yt:{video_id}", f"https://www.youtube.com/watch?v={video_id}", _YTDL_OPTS
    )


def _invalidate_audio_info(video_id):
    with _info_lock:
        _info_cache.pop(f"yt:{video_id}", None)


def _extract_soundcloud_info(uri):
    url = _decode_soundcloud_uri(uri)
    if not url:
        return None
    return _extract_media_info(f"sc:{url}", url, _SC_YTDL_OPTS)


class YouTubeBridgeLibraryProvider(backend.LibraryProvider):
    def __init__(self, backend):
        self._backend = backend

    def search(self, query=None, uris=None, exact=False):
        if not query:
            return None
        return SearchResult(uri="youtube:search", tracks=[])

    def lookup(self, uri):
        if (uri or "").startswith("soundcloud:track:"):
            info = None
            try:
                info = _extract_soundcloud_info(uri)
            except Exception as exc:
                logger.error("SoundCloud metadata resolve failed for %s: %s", uri[:80], exc)
            artists = []
            length = None
            if info:
                if info.get("uploader"):
                    artists = [Artist(name=str(info["uploader"]))]
                duration = info.get("duration")
                if isinstance(duration, (int, float)) and duration > 0:
                    length = int(duration * 1000)
            name = (info.get("title") if info else None) or "SoundCloud track"
            return [Track(uri=uri, name=name, artists=artists, length=length)]
        video_id, uri_title, meta = _parse_uri(uri)
        if not video_id:
            return []
        info = None
        if meta.get("length_ms") is not None or meta.get("artist"):
            # URI carries metadata from search/recommendations/playlist resolver:
            # avoid running yt-dlp during lookup so queues with many tracks add instantly.
            artists = [Artist(name=meta["artist"])] if meta.get("artist") else []
            return [Track(
                uri=uri,
                name=uri_title or f"YouTube video {video_id}",
                artists=artists,
                length=meta.get("length_ms"),
            )]
        try:
            info = _extract_audio_info(video_id)
        except Exception as exc:
            logger.error("YouTube metadata resolve failed for %s: %s", video_id, exc)
        artists = []
        length = None
        if info:
            if info.get("uploader"):
                artists = [Artist(name=str(info["uploader"]))]
            duration = info.get("duration")
            if isinstance(duration, (int, float)) and duration > 0:
                length = int(duration * 1000)
        name = uri_title or (info.get("title") if info else None) or f"YouTube video {video_id}"
        return [Track(uri=uri, name=name, artists=artists, length=length)]

    def get_images(self, uris):
        images = {}
        for uri in uris:
            if (uri or "").startswith("soundcloud:track:"):
                try:
                    info = _extract_soundcloud_info(uri)
                except Exception:
                    info = None
                thumbnail = (info or {}).get("thumbnail")
                if isinstance(thumbnail, str) and thumbnail.startswith("https://"):
                    images[uri] = [Image(uri=thumbnail)]
                continue
            video_id, _, _ = _parse_uri(uri)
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
        if (uri or "").startswith("soundcloud:track:"):
            try:
                info = _extract_soundcloud_info(uri)
            except Exception as exc:
                logger.error("SoundCloud audio resolve failed for %s: %s", uri[:80], exc)
                return None
            audio_url = info.get("url") if info else None
            if not audio_url:
                logger.error("SoundCloud audio resolve returned no URL for %s", uri[:80])
            return audio_url
        video_id, _, _ = _parse_uri(uri)
        if not video_id:
            return None
        try:
            info = _extract_audio_info(video_id)
        except Exception as exc:
            logger.error("YouTube audio resolve failed for %s: %s", video_id, exc)
            return None
        audio_url = info.get("url") if info else None
        if not audio_url:
            logger.error("YouTube audio resolve returned no URL for %s", video_id)
            return None
        from .relay import relay_url
        # Stream through the loopback relay so GStreamer never talks to
        # googlevideo directly (avoids intermittent souphttpsrc 403 errors).
        return relay_url(video_id)


class YouTubeBridgeBackend(pykka.ThreadingActor, backend.Backend):
    uri_schemes = ["youtube", "soundcloud"]

    def __init__(self, config, audio):
        super().__init__()
        self.uri_schemes = ["youtube", "soundcloud"]
        self.library = YouTubeBridgeLibraryProvider(self)
        self.playback = YouTubeBridgePlaybackProvider(audio=audio, backend=self)
        self.playlists = None
