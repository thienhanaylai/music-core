import json
import logging
import math
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pykka

logger = logging.getLogger(__name__)

BAND_COUNT = 10
MIN_GAIN_DB = -12.0
MAX_GAIN_DB = 12.0
# Center frequencies of GStreamer's equalizer-10bands (band0..band9).
BAND_FREQUENCIES_HZ = [29, 59, 119, 237, 474, 947, 1889, 3770, 7523, 15011]
DEFAULT_PORT = 6681
DEFAULT_STATE_FILE = "/var/lib/mopidy/data/yt_bridge_eq.json"
_ELEMENT_NAME = "eq"

_state_lock = threading.Lock()
_bootstrap_done = False


def _state_file():
    return os.environ.get("YT_BRIDGE_EQ_STATE", DEFAULT_STATE_FILE)


def normalize_bands(value):
    if not isinstance(value, (list, tuple)) or len(value) != BAND_COUNT:
        return None
    result = []
    for item in value:
        if isinstance(item, bool) or not isinstance(item, (int, float)):
            return None
        gain = float(item)
        if not math.isfinite(gain) or gain < MIN_GAIN_DB or gain > MAX_GAIN_DB:
            return None
        result.append(round(gain, 2))
    return result


def _read_saved_bands():
    try:
        with open(_state_file(), "r", encoding="utf-8") as handle:
            data = json.load(handle)
        bands = normalize_bands(data.get("bands") if isinstance(data, dict) else data)
        if bands is not None:
            return bands
    except FileNotFoundError:
        pass
    except Exception as exc:
        logger.warning("Could not read saved equalizer state: %s", exc)
    return [0.0] * BAND_COUNT


def _write_saved_bands(bands):
    path = _state_file()
    tmp = f"{path}.tmp"
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump({"bands": bands}, handle)
        os.replace(tmp, path)
    except Exception as exc:
        logger.warning("Could not save equalizer state: %s", exc)


def _eq_element(actor):
    outputs = getattr(actor, "_outputs", None)
    if outputs is None:
        return None
    try:
        return outputs.get_by_name(_ELEMENT_NAME)
    except Exception:
        return None


def _actor_eq_available(self):
    return _eq_element(self) is not None


def _actor_eq_get_bands(self):
    element = _eq_element(self)
    if element is None:
        return None
    bands = []
    for index in range(BAND_COUNT):
        try:
            bands.append(round(float(element.get_property(f"band{index}")), 2))
        except Exception:
            bands.append(0.0)
    return bands


def _actor_eq_set_bands(self, bands):
    normalized = normalize_bands(bands)
    if normalized is None:
        raise ValueError(f"bands must contain {BAND_COUNT} numbers between {MIN_GAIN_DB} and {MAX_GAIN_DB} dB")
    element = _eq_element(self)
    if element is None:
        raise RuntimeError("equalizer-10bands element is missing from the Mopidy audio pipeline")
    for index, gain in enumerate(normalized):
        element.set_property(f"band{index}", gain)
    return [round(float(element.get_property(f"band{index}")), 2) for index in range(BAND_COUNT)]


def install_eq_patch():
    """Expose equalizer controls on Mopidy's Audio actor (runs in its GStreamer thread)."""
    from mopidy.audio.actor import Audio

    Audio.eq_available = _actor_eq_available
    Audio.eq_get_bands = _actor_eq_get_bands
    Audio.eq_set_bands = _actor_eq_set_bands


def _audio_proxy():
    refs = pykka.ActorRegistry.get_by_class_name("Audio")
    if not refs:
        return None
    try:
        return refs[0].proxy()
    except Exception:
        return None


def _apply_saved_if_needed(proxy, saved=None):
    global _bootstrap_done
    with _state_lock:
        if _bootstrap_done:
            return
        bands = saved if saved is not None else _read_saved_bands()
        try:
            proxy.eq_set_bands(bands).get(timeout=2)
            _bootstrap_done = True
            logger.info("Applied saved equalizer bands: %s", bands)
        except Exception as exc:
            logger.debug("Equalizer not ready for saved state yet: %s", exc)


def _bootstrap_apply():
    saved = _read_saved_bands()
    for _ in range(120):
        with _state_lock:
            if _bootstrap_done:
                return
        proxy = _audio_proxy()
        if proxy is not None:
            try:
                if proxy.eq_available().get(timeout=1):
                    _apply_saved_if_needed(proxy, saved)
                    with _state_lock:
                        if _bootstrap_done:
                            return
            except Exception:
                pass
        time.sleep(0.5)


def eq_status():
    saved = _read_saved_bands()
    proxy = _audio_proxy()
    if proxy is None:
        return {
            "available": False,
            "bands": saved,
            "min": MIN_GAIN_DB,
            "max": MAX_GAIN_DB,
            "frequencies": BAND_FREQUENCIES_HZ,
        }
    try:
        available = bool(proxy.eq_available().get(timeout=2))
    except Exception as exc:
        logger.warning("Equalizer availability check failed: %s", exc)
        available = False
    if not available:
        return {
            "available": False,
            "bands": saved,
            "min": MIN_GAIN_DB,
            "max": MAX_GAIN_DB,
            "frequencies": BAND_FREQUENCIES_HZ,
        }
    _apply_saved_if_needed(proxy, saved)
    try:
        bands = proxy.eq_get_bands().get(timeout=2)
    except Exception as exc:
        logger.warning("Equalizer read failed: %s", exc)
        return {
            "available": False,
            "bands": saved,
            "min": MIN_GAIN_DB,
            "max": MAX_GAIN_DB,
            "frequencies": BAND_FREQUENCIES_HZ,
        }
    return {
        "available": True,
        "bands": bands if bands is not None else saved,
        "min": MIN_GAIN_DB,
        "max": MAX_GAIN_DB,
        "frequencies": BAND_FREQUENCIES_HZ,
    }


def eq_set_bands(bands):
    global _bootstrap_done
    normalized = normalize_bands(bands)
    if normalized is None:
        raise ValueError(f"bands must contain {BAND_COUNT} numbers between {MIN_GAIN_DB} and {MAX_GAIN_DB} dB")
    proxy = _audio_proxy()
    if proxy is None:
        raise RuntimeError("Mopidy audio actor is not available")
    try:
        applied = proxy.eq_set_bands(normalized).get(timeout=3)
    except Exception as exc:
        raise RuntimeError(str(exc) or "Could not update equalizer bands") from exc
    with _state_lock:
        _bootstrap_done = True
    _write_saved_bands(applied)
    return {
        "available": True,
        "bands": applied,
        "min": MIN_GAIN_DB,
        "max": MAX_GAIN_DB,
        "frequencies": BAND_FREQUENCIES_HZ,
    }


class _EqHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):  # noqa: A002
        logger.debug("eq http: " + format, *args)

    def _send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path in ("/eq", "/eq/"):
            self._send_json(200, eq_status())
        elif path == "/healthz":
            self._send_json(200, {"status": "ok"})
        else:
            self._send_json(404, {"error": {"code": "NOT_FOUND", "message": "Not found"}})

    def do_PUT(self):
        path = self.path.split("?", 1)[0]
        if path not in ("/eq", "/eq/"):
            self._send_json(404, {"error": {"code": "NOT_FOUND", "message": "Not found"}})
            return
        try:
            length = int(self.headers.get("Content-Length", "0") or "0")
        except ValueError:
            length = 0
        if length <= 0 or length > 8192:
            self._send_json(400, {"error": {"code": "INVALID_EQ_BANDS", "message": "Body must contain a bands array"}})
            return
        try:
            data = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            self._send_json(400, {"error": {"code": "INVALID_JSON", "message": "Invalid JSON body"}})
            return
        bands = normalize_bands(data.get("bands") if isinstance(data, dict) else None)
        if bands is None:
            self._send_json(400, {
                "error": {
                    "code": "INVALID_EQ_BANDS",
                    "message": f"bands must contain {BAND_COUNT} numbers between {MIN_GAIN_DB} and {MAX_GAIN_DB} dB",
                }
            })
            return
        try:
            self._send_json(200, eq_set_bands(bands))
        except Exception as exc:
            logger.warning("Equalizer update failed: %s", exc)
            self._send_json(502, {"error": {"code": "EQ_UNAVAILABLE", "message": str(exc)}})


class _EqServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def start_eq_server(port=None):
    if port is None:
        port = int(os.environ.get("YT_BRIDGE_EQ_PORT", str(DEFAULT_PORT)))
    try:
        server = _EqServer(("0.0.0.0", port), _EqHandler)
    except OSError as exc:
        logger.error("Could not start equalizer control server on :%s: %s", port, exc)
        return
    threading.Thread(target=server.serve_forever, name="yt-bridge-eq-http", daemon=True).start()
    threading.Thread(target=_bootstrap_apply, name="yt-bridge-eq-bootstrap", daemon=True).start()
    logger.info("YT bridge equalizer control listening on :%s", port)
