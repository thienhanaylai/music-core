# API contract

Base URL: http://127.0.0.1:8090 (Docker port có thể cấu hình). Prefix /api/v1. JSON UTF-8. Triển khai nội bộ/LAN tin cậy: **không yêu cầu token hay đăng nhập**. Chỉ mở port ra ngoài khi có firewall/reverse proxy bảo vệ.

| Method | Endpoint | Request / query | Response |
|---|---|---|---|
| GET | / | — | Web UI React (HTML + assets) |
| GET | /manifest.webmanifest | — | PWA manifest + shortcuts |
| GET | /sw.js | — | Service worker (HTTPS/localhost) |
| GET | /icons/:file | — | PWA icons 192/512/maskable/apple-touch |
| GET | /healthz | — | {status:"ok"} |
| GET | /api/v1/ready | — | {mopidy: version} |
| GET | /api/v1/search | q (2–240 ký tự), limit 1–25 (default 15), cursor (tuỳ chọn), source (`youtube` mặc định hoặc `soundcloud`) | {items,nextCursor,hasMore,source,cache,elapsedMs} — lần đầu trả kèm `nextCursor`; truyền lại `cursor` để tải trang tiếp theo |
| GET | /api/v1/suggest | q, limit | {items: string[],cache,elapsedMs} |
| GET | /api/v1/recommendations | — (hoặc `?cursor=more-1|more-2` để tải thêm mục mở rộng) | {sections:[{id,title,source:personal|interest|explore|home,description?,items,nextCursor?}],nextCursor,personalized,cache,elapsedMs} (mỗi mục tối đa 25 bài, cache 15 phút; `nextCursor` trong từng mục dùng cho nút Xem thêm) |
| GET | /api/v1/recommendations/more | cursor (lấy từ `section.nextCursor`) | {items,nextCursor,elapsedMs} — tải thêm bài cho đúng mục đề xuất (YouTube TV continuation hoặc truy vấn HTML bổ sung) |
| GET | /api/v1/youtube/auth | — | {connected,pending,error} |
| GET | /api/v1/history | — | {searches:[{query,source,at}],played:[{uri,id,title,artists,album,durationSeconds,thumbnail,source,url,playedAt,plays}]} |
| POST | /api/v1/history/played | {uri,title?,artists?,durationSeconds?,thumbnail?,album?} | ghi thủ công một bài đã phát, trả về toàn bộ lịch sử (tự động ghi qua Mopidy event `track_playback_started`) |
| DELETE | /api/v1/history/played | — | xoá lịch sử đã nghe, trả về snapshot mới |
| DELETE | /api/v1/history/search | — | xoá lịch sử tìm kiếm, trả về snapshot mới |
| POST | /api/v1/youtube/auth/start | — | {connected,pending:{verificationUrl,userCode,expiresIn,...},error} — bắt đầu Google device-code login |
| POST | /api/v1/youtube/auth/logout | — | Xoá token Gmail đã lưu, trả về trạng thái disconnected |
| GET | /api/v1/library/search | q, limit | {items: Mopidy Track[]} |
| GET | /api/v1/player | — | {state,track,positionMs,volume} |
| GET | /api/v1/queue | — | Mopidy TlTrack[] |
| POST | /api/v1/queue | {uri: local:track:... hoặc youtube:video/... hoặc soundcloud:track:...} | 201, TlTrack[] |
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
| GET | /api/v1/player/eq | — | {available,bands:[10 số dB],min,max,frequencies:[10 Hz]} |
| PUT | /api/v1/player/eq | {bands:[10 số -12..12 dB]} | {available,bands,min,max,frequencies} — áp dụng ngay vào equalizer-10bands trong pipeline GStreamer của Mopidy |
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

The item is metadata from YouTube Music (`source: youtube`) or SoundCloud (`source: soundcloud`, with `uri: soundcloud:track:...`). In the Web UI, **Phát ngay** / **Thêm vào hàng đợi** converts the item to a `youtube:video/<encoded-title>.<id>` URI or uses the SoundCloud `uri` so Mopidy plays its audio through the server speakers using yt-dlp. The `url` field remains the official YouTube/SoundCloud page URL. For local server playback you can also choose a scanned local track from /library/search (URI `local:track:...`).

Errors:

```json
{"error":{"code":"YOUTUBE_TIMEOUT","message":"YouTube search timed out"}}
```

- 400 invalid input / unsupported non-local playback
- 404 local track absent
- 502 provider or Mopidy request failed
- 503 bounded concurrent search or event clients; Retry-After: 1
- 504 upstream timeout

Security note: deployment này dành cho mạng nội bộ/LAN. Không có token, không có session/cookie. Không public trực tiếp ra Internet; nếu cần truy cập từ ngoài, đặt sau VPN hoặc reverse proxy có xác thực + HTTPS.

Realtime: the SSE endpoint shares one Mopidy WebSocket. Subscribe with EventSource or fetch stream. Event names: connected, disconnected, heartbeat, tracklist_changed, playback_state_changed, track_playback_started, track_playback_ended, track_playback_paused, track_playback_resumed, seeked, volume_changed, mute_changed, options_changed. Use /player and /queue for initial state (and resync after reconnect).

Frontend client example: see frontend-client.js; it uses no auth and has no browser-facing YouTube audio extraction.
