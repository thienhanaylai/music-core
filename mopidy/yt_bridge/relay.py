"""Local HTTP relay that streams YouTube audio to GStreamer.

GStreamer's souphttpsrc intermittently gets HTTP 403 directly from
googlevideo (notably when switching tracks quickly or when a cached URL is
rejected). The relay fetches the upstream stream in Python, refreshes the
URL through yt-dlp when necessary, and serves the bytes to GStreamer over a
loopback-only HTTP endpoint.
"""

import http.client
import http.server
import logging
import re
import threading
from urllib.parse import urlsplit

logger = logging.getLogger(__name__)

_RELAY_HOST = "127.0.0.1"
_RELAY_PORT = 6682
_URI_RE = re.compile(r"^/yt/(?P<video_id>[A-Za-z0-9_-]{11})$")
_BROWSER_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
)


def relay_url(video_id):
    return f"http://{_RELAY_HOST}:{_RELAY_PORT}/yt/{video_id}"


class _RelayServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


class _RelayHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        logger.debug("stream relay: " + fmt, *args)

    def _send_empty(self, status):
        self.send_response(status)
        self.send_header("Content-Length", "0")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True

    def do_GET(self):
        from . import backend  # local import avoids a circular module import

        match = _URI_RE.match(urlsplit(self.path).path)
        if not match:
            self._send_empty(404)
            return
        video_id = match.group("video_id")
        range_header = self.headers.get("Range")

        for _attempt in range(2):
            try:
                info = backend._extract_audio_info(video_id)
            except Exception as exc:
                logger.warning("relay resolve failed for %s: %s", video_id, exc)
                info = None
            upstream_url = (info or {}).get("url")
            if not upstream_url:
                break
            try:
                conn, response = self._open_upstream(upstream_url, range_header)
            except Exception as exc:
                logger.warning("relay upstream error for %s: %s", video_id, exc)
                backend._invalidate_audio_info(video_id)
                continue
            status = response.status
            if status in (200, 206):
                self._stream_response(conn, response, status)
                return
            # Cached googlevideo URLs can start returning 403; refresh once.
            try:
                response.read(512)
            except Exception:
                pass
            conn.close()
            backend._invalidate_audio_info(video_id)
            if status not in (401, 403, 404, 410, 429):
                break
        self._send_empty(502)

    def _open_upstream(self, upstream_url, range_header):
        parts = urlsplit(upstream_url)
        if parts.scheme != "https" or not parts.hostname:
            raise ValueError("unsupported upstream URL")
        conn = http.client.HTTPSConnection(parts.hostname, parts.port or 443, timeout=20)
        path = parts.path + ("?" + parts.query if parts.query else "")
        headers = {
            "User-Agent": _BROWSER_UA,
            "Accept": "*/*",
            "Accept-Encoding": "identity",
            "Connection": "close",
        }
        if range_header:
            headers["Range"] = range_header
        conn.request("GET", path, headers=headers)
        response = conn.getresponse()
        return conn, response

    def _stream_response(self, conn, response, status):
        self.close_connection = True
        try:
            self.send_response(status)
            for name in ("Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"):
                value = response.getheader(name)
                if value:
                    self.send_header(name, value)
            self.send_header("Connection", "close")
            self.end_headers()
            while True:
                chunk = response.read(65536)
                if not chunk:
                    break
                self.wfile.write(chunk)
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as exc:
            logger.debug("relay stream ended early: %s", exc)
        finally:
            try:
                response.close()
                conn.close()
            except Exception:
                pass


_server = None


def start_relay_server():
    global _server
    if _server is not None:
        return
    try:
        server = _RelayServer((_RELAY_HOST, _RELAY_PORT), _RelayHandler)
        thread = threading.Thread(target=server.serve_forever, name="yt-stream-relay", daemon=True)
        thread.start()
        _server = server
        logger.info("YouTube stream relay listening on http://%s:%s", _RELAY_HOST, _RELAY_PORT)
    except OSError as exc:
        logger.error("Could not start YouTube stream relay on %s:%s: %s", _RELAY_HOST, _RELAY_PORT, exc)
