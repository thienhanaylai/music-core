# API contract

Base URL: http://127.0.0.1:8090 (Docker port có thể cấu hình). Prefix /api/v1. JSON UTF-8. Authorization: Bearer <API_TOKEN> hoặc cookie phiên HttpOnly từ /api/v1/login. Ngoại lệ công khai: GET /healthz, GET / (Web UI), POST /api/v1/login.

| Method | Endpoint | Request / query | Response |
|---|---|---|---|
| GET | / | — | Web UI React (HTML + assets) |
| GET | /healthz | — | {status:"ok"} |
| POST | /api/v1/login | {token: API_TOKEN} | 200 {ok:true} + Set-Cookie HttpOnly SameSite=Strict |
| POST | /api/v1/logout | cookie/bearer | 200 {ok:true}, xoá cookie phiên |
| GET | /api/v1/session | cookie/bearer | {authenticated:true, method:"cookie"|"bearer"} |
| GET | /api/v1/ready | — | {mopidy: version} |
| GET | /api/v1/search | q (2–120 ký tự), limit 1–25 | {items,cache,elapsedMs} |
| GET | /api/v1/suggest | q, limit | {items: string[],cache,elapsedMs} |
| GET | /api/v1/library/search | q, limit | {items: Mopidy Track[]} |
| GET | /api/v1/player | — | {state,track,positionMs,volume} |
| GET | /api/v1/queue | — | Mopidy TlTrack[] |
| POST | /api/v1/queue | {uri: local:track:...} | 201, TlTrack[] |
| DELETE | /api/v1/queue/:tlid | tlid integer | removed items |
| DELETE | /api/v1/queue | — | Mopidy clear result |
| GET | /api/v1/queue/options | — | {repeat, random, consume} |
| PUT | /api/v1/queue/options | {repeat?, random?, consume?} booleans | {ok:true} |
| POST | /api/v1/player/play | {} or {tlid:integer} | Mopidy result |
| POST | /api/v1/player/pause | — | Mopidy result |
| POST | /api/v1/player/resume | — | Mopidy result |
| POST | /api/v1/player/stop | — | Mopidy result |
| POST | /api/v1/player/next | — | Mopidy result |
| POST | /api/v1/player/previous | — | Mopidy result |
| PUT | /api/v1/player/seek | {positionMs: integer >= 0} | boolean |
| PUT | /api/v1/player/volume | {volume: integer 0–100} | boolean |
| GET | /api/v1/events | Accept: text/event-stream | SSE events |
| GET | /api/v1/metrics | — | search counters, memory, uptime |

For search/suggest:
- Header X-Cache: HIT, MISS, COALESCED.
- Header Server-Timing: search;dur=... (server-side time in ms).
- `elapsedMs` does not include round trip to client.
- COALESCED means shared pending upstream call for a duplicate request, not an instant cache hit.

Metadata item schema (example synthetic data):

```json
{
  "source": "youtube",
  "id": "abcdefghijk",
  "title": "Example result",
  "artists": ["Example artist"],
  "album": null,
  "durationSeconds": 180,
  "thumbnail": null,
  "url": "https://www.youtube.com/watch?v=abcdefghijk",
  "playback": "youtube"
}
```

The item is metadata only. Render title and source attribution; open the official URL for YouTube playback. For direct server speaker playback, choose a scanned local track from /library/search. Such local tracks are represented using Mopidy's own Track JSON model (uri, name, artists, length, etc.).

Errors:

```json
{"error":{"code":"YOUTUBE_TIMEOUT","message":"YouTube search timed out"}}
```

- 400 invalid input / unsupported non-local playback
- 401 invalid API token / phiên hết hạn
- 403 cookie mutation cross-origin (CSRF)
- 404 local track absent
- 502 provider or Mopidy request failed
- 503 bounded concurrent search or event clients; Retry-After: 1
- 504 upstream timeout

Session cookie: `mc_session=<random>; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800`. Session lưu trong RAM của API container, reset khi restart; đăng nhập lại bằng API token. Cookie mutation yêu cầu same-origin (Origin nếu có phải khớp Host).

Realtime: the SSE endpoint shares one Mopidy WebSocket. Subscribe with authenticated fetch stream; EventSource cannot set arbitrary authorization headers. Event names: connected, disconnected, heartbeat, tracklist_changed, playback_state_changed, track_playback_started, track_playback_ended, track_playback_paused, track_playback_resumed, seeked, volume_changed, mute_changed, options_changed. Use /player and /queue for initial state (and resync after reconnect).

Frontend client example: see frontend-client.js; it does not store the token and has no browser-facing YouTube audio extraction.
