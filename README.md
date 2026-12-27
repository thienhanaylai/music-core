# Pao Music — Mopidy + YouTube.js Search Core

Backend + **Web UI React** dành cho server Linux 2 vCPU / 2 GB RAM. Hai container: Fastify (Node.js) phục vụ Web UI + REST + SSE, và Mopidy (GStreamer + ALSA) phát nhạc local. Không cần Redis, MongoDB, Elasticsearch hoặc MPV.

## Tính năng

- **Web UI React (Vite)** hiện đại, responsive, có sẵn tại `http://<BIND_ADDRESS>:8090/`:
  - Truy cập trực tiếp trong LAN, không cần token hay đăng nhập (chỉ dùng nội bộ).
  - Tab **Đề xuất**: các mục **theo gu nhạc** (Lofi chill, Tây Nguyên Sound, Bạn Có Tài Mà, The Weeknd, US-UK, TikTok), nhạc thịnh hành / video mới / gợi ý công khai từ YouTube Music (explore + home feed, cache 15 phút, tối đa 25 bài/mục), phát ngay ra loa server. Trên web desktop mỗi mục hiển thị dạng **lưới 4 cột** với thumbnail **16:9** kiểu YouTube, trên mobile cuộn ngang; mỗi thẻ có badge **thời lượng** ở góc ảnh, livestream hiển thị **🔴 Livestream**, playlist/mix hiển thị **Tuyển tập** và khi bấm **Phát ngay** sẽ tải toàn bộ danh sách mix (qua endpoint `/next` của YouTube) rồi thêm cả playlist vào hàng đợi và phát từ bài gốc; playlist lỗi/không phân giải được sẽ tự fallback phát video gốc; các mục cá nhân hoá Gmail được mở rộng bằng continuation của YouTube TV (tối đa 25 bài/mục, gồm Đề xuất, Nghe lại, Đã xem gần đây, Kênh đã đăng ký); **ở cuối từng mục** có nút **Xem thêm** để tải thêm bài cho riêng mục đó (mục cá nhân hoá dùng continuation YouTube TV, mục gu nhạc dùng thêm truy vấn YouTube HTML); API cũng hỗ trợ các trang mục mở rộng qua `?cursor=more-1|more-2` (Nhạc Việt, Nhạc trẻ, Piano, EDM, Bolero, Rap Việt, K-Pop, Nhạc Hoa, Acoustic, Indie, Jazz, Chill); nút icon ở góc phải mỗi mục cho phép **thu gọn thành một hàng** hoặc **mở rộng dạng lưới** (ghi nhớ lựa chọn theo trình duyệt); có chip điều hướng nhanh giữa các mục gu nhạc.
  - **Kết nối Gmail/YouTube (device-code login)**: bấm *Kết nối Gmail để cá nhân hoá*, mở `google.com/device`, nhập mã hiển thị trên màn hình và cho phép trên Google. Sau khi kết nối, tab Đề xuất lấy **trang chủ YouTube Music đã cá nhân hoá** của tài khoản bạn; token lưu server-side trong volume `api-data` (`/data/youtube-auth.json`, quyền 600), có nút ngắt kết nối.
  - Tìm kiếm **YouTube** & **SoundCloud** (tab chọn nguồn **YouTube / SoundCloud** trong tab Khám phá): kết quả YouTube lấy từ trang tìm kiếm YouTube (`youtube.com/results`, phân trang bằng continuation của YouTube) nên cùng từ khoá cho thứ tự kết quả giống YouTube; có gợi ý autocomplete hiển thị dạng popover nổi (không bị cắt bởi khung tìm kiếm); **Phát ngay** hoặc **Thêm vào hàng đợi** để phát trực tiếp ra loa server.
  - **Phát nhạc từ URL**: dòng *Phát từ URL* gộp chung trong khung tìm kiếm của tab Khám phá, hỗ trợ dán link video/playlist YouTube (`youtube.com`, `youtu.be`, `music.youtube.com`, `youtube.com/playlist`, `watch?...&list=...`) hoặc link bài hát SoundCloud; API `POST /api/v1/player/play-url` tự phân giải metadata/playlist, thêm vào hàng đợi Mopidy và phát ngay. Dán link vào ô tìm kiếm chính cũng tự nhận diện và phát.
  - Quản lý hàng đợi nhạc local + YouTube, phát/tạm dừng/dừng/bài trước/bài sau, tua, âm lượng, lặp lại/ngẫu nhiên/tự xoá.
  - **Lịch sử đã nghe & lịch sử tìm kiếm**: tự động lưu server-side trong volume `api-data` (`/data/history.json`, quyền 600) — mọi lần tìm kiếm và mọi bài phát qua Mopidy (`track_playback_started`) được ghi lại, chống trùng, tối đa 30 từ khoá / 50 bài gần nhất. Sidebar trái có 2 khối **Lịch sử đã nghe** (bấm để phát lại, có nút xoá) và **Lịch sử tìm kiếm** (bấm để tìm lại, có nút xoá); ô tìm kiếm trên header hiển thị **Tìm kiếm gần đây** trước gợi ý nhanh.
  - **Trang chi tiết bài hát** kiểu SoundCloud: bấm vào ảnh bìa/tên bài ở Đề xuất, Khám phá, Thư viện local hoặc bấm vào vùng đang phát (ảnh bìa + tên bài) trên thanh phát nhạc để mở trang chi tiết với **đĩa than xoay quanh ảnh bìa thumbnail** (quay khi đang phát), tiêu đề, nghệ sĩ, nguồn, thời lượng/🔴 Livestream/Tuyển tập, nút Phát ngay, Thêm vào hàng đợi, Quay lại, **thanh timeline tiến độ** (kéo để tua khi bài đang phát, đồng bộ với thời gian thực) và khối **Hàng đợi / Tiếp theo sẽ phát** hiển thị bài đang phát cùng các bài kế tiếp (kèm tiêu đề, nghệ sĩ, thời lượng); với thẻ playlist, trang chi tiết tự tải và hiển thị **danh sách toàn bộ bài hát trong playlist** (số thứ tự, ảnh thu nhỏ, tiêu đề, nghệ sĩ, thời lượng) trước khi phát để biết playlist gồm những bài nào.
  - **Phát ngay tức thì**: nút Phát ngay gọi một request `POST /api/v1/player/play` với URI kèm metadata (`?length=<ms>&artist=<tên>`, giúp Mopidy thêm vào hàng đợi ngay mà không chạy yt-dlp lúc lookup) và cập nhật lạc quan thanh phát nhạc/đĩa xoay ngay lập tức, không chờ polling hay sleep; playlist dùng `POST /api/v1/player/play-playlist`.
  - Cập nhật trạng thái realtime qua SSE, đồng bộ player ~1 giây/lần khi SSE tạm gián đoạn.
  - Giao diện responsive cho máy tính, tablet và điện thoại.
- **YouTube.js (`youtubei.js`)** + trang tìm kiếm YouTube lấy metadata YouTube thường (video/playlist) và `oEmbed`/`/player` cho phát từ URL; **SoundCloud** tìm qua SoundCloud public API (client_id tự động lấy từ trang chủ, cache 1 giờ; `resolve` cho link SoundCloud). Khi chọn bài, API tạo URI `youtube:video/...` hoặc `soundcloud:track:<base64url(permalink)>` và Mopidy container resolve audio bằng **yt-dlp + Deno** rồi phát qua GStreamer/ALSA ra loa server.
- **Mopidy** phát cả **nhạc local được phép sử dụng** (`local:track:...`), **âm thanh YouTube** (`youtube:video/...`) và **SoundCloud** (`soundcloud:track:...`), quản lý hàng đợi và âm lượng. Pipeline GStreamer có sẵn `audioconvert ! audioresample ! equalizer-10bands name=eq ! audioconvert ! audioresample ! alsasink`, điều khiển bởi extension `yt_bridge` qua cổng nội bộ 6681 (không publish ra host), nên EQ 10 băng tần chạy ngay trong engine hiện tại.
- Hai tác vụ độc lập để lỗi từ YouTube không làm dừng nhạc local.

## Kiến trúc

```
Web UI React (Vite) + REST/SSE client
    │  HTTP nội bộ (không cần token)
    ▼
Fastify :8090 ── SearchService ── LRU TTL ── YouTube.js metadata
    │
    ├─ /api/v1/library, /queue, /player ── JSON-RPC ── Mopidy :6680 (internal)
    ├─ /api/v1/events ── 1 WebSocket tới Mopidy, nhiều SSE client
    └─ / (public/index.html + assets) ── Web UI React đã build
                                            │ LocalBackend (file local)
                                            │ yt_bridge (yt-dlp + Deno) → audio YouTube
                                            ▼ GStreamer
                                        ALSA /dev/snd
```

## 1. Cài đặt Docker

Yêu cầu: Linux x86_64/arm64, Docker + Compose v2, card âm thanh đã được host nhận diện, kết nối tới registry, npm và YouTube. Port host mặc định 8090. Lệnh chạy trong thư mục chứa `compose.yaml`.

```bash
cp .env.example .env
chmod 600 .env

ls -l /dev/snd
# Nếu máy có alsa-utils:
aplay -l
stat -c '%g' /dev/snd/controlC*
```

Sửa `.env`:

- `ALSA_DEVICE=default`, hoặc ví dụ `ALSA_DEVICE=hw:0,0` / `plughw:1,0` (số card và device phải dựa trên kết quả `aplay -l`).
- `AUDIO_GID` bằng group số thực tế của device trên host (thường 29).
- `MUSIC_DIR=./music` hoặc đường dẫn thư viện nhạc được phép sử dụng.
- `BIND_ADDRESS=127.0.0.1` để dùng SSH tunnel / reverse proxy; đặt IP LAN cụ thể (ví dụ `192.168.2.250`) nếu bạn chủ động cấu hình firewall và HTTPS; không public Mopidy.

```bash
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 api mopidy
curl -fsS http://127.0.0.1:8090/healthz
```

`docker compose up -d --build` sẽ build frontend React (Vite) trong stage `frontend-build` rồi copy bản `dist` vào image API ở `/app/public`. Mopidy container không publish port 6680 ra host; module stream không được bật; không có proxy JSON-RPC tùy ý. API container và Mopidy container giới hạn 512 MiB RAM / 1 CPU mỗi container, có thể chỉnh nếu cần.

## 2. Xác nhận card âm thanh và thư viện

```bash
docker compose exec mopidy aplay -l
docker compose exec mopidy aplay -L
# Scan khi thêm hoặc xóa file trong thư mục nhạc local:
docker compose exec mopidy mopidy --config /etc/mopidy/mopidy.conf local scan
```

Nếu không nghe âm thanh, dừng playback trước khi kiểm tra thiết bị. Nếu tiến trình khác đang giữ thiết bị ALSA độc quyền, bạn cần tạm dừng tiến trình đó.

```bash
# Xem tiến trình giữ card; chạy trên host nếu có fuser:
sudo fuser -v /dev/snd/*

# Test tone (nhỏ âm lượng loa trước khi chạy; sửa ALSA_DEVICE đúng thiết bị)
docker compose exec mopidy speaker-test -D hw:0,0 -t sine -f 440 -l 1
# Ctrl+C nếu cần dừng.
```

Muốn đổi thiết bị: sửa `ALSA_DEVICE` trong `.env` rồi chạy `docker compose up -d mopidy`. Mặc định âm lượng Mopidy 50%; có thể điều chỉnh từ Web UI hoặc API.

## 3. Web UI React

Mở `http://<BIND_ADDRESS>:8090/` trên trình duyệt (cùng LAN nếu bind IP LAN). **Truy cập trực tiếp, không cần token hay đăng nhập** (dành cho mạng nội bộ tin cậy).

1. Tab **Đề xuất** (mặc định): xem các nhóm **Thịnh hành**, **Video nhạc mới**, gợi ý từ YouTube Music; bấm **Kết nối Gmail để cá nhân hoá** nếu muốn đề xuất riêng theo tài khoản Google (nhập mã tại `google.com/device`). Bấm **Phát ngay** / nút thêm để phát qua loa server.
2. Tab **Khám phá**: chọn nguồn **YouTube Music** hoặc **SoundCloud**, tìm metadata, gợi ý autocomplete khi nhập (kết hợp gợi ý YouTube + từ khoá gu nhạc: Lofi, Tây Nguyên Sound, Bạn Có Tài Mà, The Weeknd, US-UK, TikTok); chip **Gu nhạc của bạn** tìm nhanh; kết quả hiển thị dạng danh sách gọn kèm nút **Phát ngay**, **Thêm vào hàng đợi**, **Sao chép link**; tự động tải thêm kết quả khi cuộn tới cuối danh sách (kèm nút **Tải thêm kết quả**).
3. Tab **Thư viện local**: tìm file đã scan, bấm **Phát ngay** hoặc **Thêm vào hàng đợi**; nhạc phát trực tiếp ra loa server.
4. Panel **Hàng đợi** nằm trong sidebar bên trái (bố cục giống YouTube: điều hướng, hàng đợi, lịch sử ở trái; nội dung chính rộng bên phải; trên mobile là tab **Hàng đợi**): xem/thêm/xoá bài, bật **Lặp lại / Ngẫu nhiên / Tự xoá**.
5. **Thanh tìm kiếm nhanh trên header** (mọi tab): gõ từ khoá hoặc focus để xem gợi ý nhanh theo gu nhạc + gợi ý YouTube; chọn/Enter sẽ chuyển sang tab Khám phá và tìm ngay.
6. Thanh phát dưới cùng: play/pause/dừng/bài trước/bài sau, tua, âm lượng, nút **Equalizer** (10 băng tần, preset Phẳng/Lofi/Bass Boost/Vocal/Rock/Pop/Treble Boost, áp dụng trực tiếp trong pipeline GStreamer của Mopidy, tự lưu và khôi phục sau restart), trạng thái realtime.

**Đề xuất & Gmail:** tab **Đề xuất** luôn có nguồn công khai của YouTube Music (explore/home feed theo khu vực `YOUTUBE_REGION`/`YOUTUBE_LANG`, cache `RECOMMEND_CACHE_TTL_MS`). Khi bấm **Kết nối Gmail**, API dùng luồng **Google OAuth device-code** của YouTube (mã tại `google.com/device`, không cần tạo Google Cloud project hay HTTPS redirect); sau khi đăng nhập, `getHomeFeed()` trả về đề xuất cá nhân hoá. Token OAuth được lưu server-side trong volume Docker `api-data` (`YOUTUBE_AUTH_FILE=/data/youtube-auth.json`, `chmod 600`), không gửi xuống trình duyệt; **Ngắt kết nối** sẽ xoá token và quay về đề xuất công khai. Đây là luồng không chính thức của YouTube TV/YouTube.js và có thể bị Google thay đổi hoặc giới hạn tài khoản; dùng có trách nhiệm. Khi YouTube tạm chặn endpoint tìm kiếm (HTTP 403) hoặc phiên Gmail không lấy được trang chủ, API tự fallback sang tìm kiếm HTML công khai và feed explore/home công khai nên tab Đề xuất vẫn có dữ liệu thay vì lỗi 502; token Gmail đã lưu không bị xoá khi lỗi mạng tạm thời. Lưu ý: YouTube hiện từ chối token OAuth device-code (TV client) khi gửi lên client WEB_REMIX/WEB (HTTP 400 “invalid argument”), nên Pao Music dùng **YouTube TV client (`client: TV`)** cho các mục cá nhân hoá (Đề xuất, Nghe lại, Danh sách nhạc kết hợp, Đã xem gần đây) và luôn dùng phiên ẩn danh cho tìm kiếm, gợi ý, explore/home công khai; nếu mục cá nhân hoá lỗi thì app vẫn hiển thị đề xuất công khai bình thường.

Lưu ý bảo mật: vì không có token, chỉ bind LAN/localhost và không public trực tiếp ra Internet. Nếu cần truy cập từ xa, dùng VPN hoặc reverse proxy có xác thực + HTTPS.

### Web app (PWA) & lối tắt trên điện thoại

- Web UI có `manifest.webmanifest`, bộ icon 192/512 + maskable, `apple-touch-icon`, thẻ meta iOS/Android và service worker để cài như ứng dụng.
- Trên giao diện có nút **Cài ứng dụng**:
  - **iPhone/iPad Safari**: Chia sẻ → Thêm vào Màn hình chính → Thêm.
  - **Android Chrome**: menu ⋮ → Thêm vào màn hình chính / Cài đặt ứng dụng.
  - **Chrome/Edge desktop**: biểu tượng cài đặt trên thanh địa chỉ hoặc menu → Cài đặt.
- Sau khi thêm, nhấn giữ icon **Pao Music** trên màn hình chính để mở **lối tắt**: Đề xuất (`/?view=recommend`), Khám phá YouTube Music (`/?view=search`), Thư viện local (`/?view=local`), Hàng đợi (`/?view=queue`).
- Giao diện mobile được tối ưu riêng: thanh điều hướng 3 tab gọn, hàng đợi thành tab riêng, player 3 hàng nhỏ gọn sát đáy màn hình, nút chạm ≥40px, hỗ trợ tai thỏ (safe-area).
- Lưu ý: service worker/PWA standalone đầy đủ cần **HTTPS hoặc localhost**; khi mở qua HTTP LAN, trình duyệt vẫn tạo được lối tắt màn hình chính (iOS hỗ trợ tốt; Android có thể chỉ mở dạng tab). Muốn cài PWA chuẩn trên Android, đặt sau HTTPS (reverse proxy/Cloudflare Tunnel/VPN).

### Phát triển local (không cần Docker/Mopidy)

Yêu cầu Node.js >= 22. Tại thư mục gốc repo, cài dependency một lần:

```bash
npm ci
cd frontend && npm ci && cd ..
```

Chạy **cả backend API và frontend Vite** bằng một lệnh duy nhất:

```bash
npm run dev
```

- Web UI dev: http://127.0.0.1:5173/ (Vite proxy `/api` và `/healthz` sang API local :8090)
- Backend API: http://127.0.0.1:8090 (mặc định `HOST=127.0.0.1`, `PORT=8090`, `YOUTUBE_AUTH_FILE` đặt trong thư mục temp)
- Không có Mopidy/Docker trên máy vẫn xem và phát triển được **Tìm kiếm**, **Đề xuất**, giao diện mobile/PWA; phần phát nhạc local và equalizer sẽ báo Mopidy offline cho đến khi chạy container Mopidy.
- Có thể đổi biến môi trường trước khi chạy, ví dụ PowerShell:
  ```powershell
  $env:MOPIDY_URL="http://127.0.0.1:6680"; npm run dev
  ```

Chỉ chạy riêng frontend:

```bash
cd frontend
npm run dev   # Vite :5173, cần backend :8090 riêng (npm start ở thư mục gốc)
npm run build # build vào frontend/dist
```

Frontend nằm trong `frontend/` (React 19 + Vite). Source backend nằm trong `src/`; static build được serve bởi Fastify tại `/` và `/assets/*`.

## 4. Gọi API trực tiếp

```bash
set -a; . ./.env; set +a
BASE="http://127.0.0.1:${PORT:-8090}"

curl -fsS "$BASE/api/v1/ready"

# Search YouTube Music metadata
curl -sS -G "$BASE/api/v1/search" \
  --data-urlencode 'q=nhạc acoustic' --data-urlencode 'limit=15'

# Gợi ý khi nhập
curl -sS -G "$BASE/api/v1/suggest" \
  --data-urlencode 'q=nhạc ac' --data-urlencode 'limit=8'

# Search thư viện được phép phát local
curl -sS -G "$BASE/api/v1/library/search" \
  --data-urlencode 'q=sample'
```

Dùng URI `local:track:...` có trong kết quả library/search, URI `youtube:video/...` hoặc `soundcloud:track:...` từ kết quả search để queue. Không dùng URL bên ngoài tùy ý làm URI phát.

```bash
# Thay bằng URI thực trả về bởi local search
curl -fsS -H 'Content-Type: application/json' \
  -X POST "$BASE/api/v1/queue" -d '{"uri":"local:track:sample.wav"}'
curl -fsS -H 'Content-Type: application/json' \
  -X POST "$BASE/api/v1/player/play" -d '{}'
curl -fsS "$BASE/api/v1/player"
curl -fsS -X PUT -H 'Content-Type: application/json' \
  "$BASE/api/v1/player/volume" -d '{"volume":35}'
```

Xem [API contract](docs/API.md) và [ví dụ tích hợp frontend](docs/frontend-client.js). Triển khai nội bộ không yêu cầu token; chỉ mở LAN/localhost và không public trực tiếp ra Internet. SSE cần tắt response buffering (Nginx: `proxy_buffering off;`).

## 5. Mục tiêu hiệu năng (SLO)

| Mục tiêu | Giải pháp |
|---|---|
| Cache p95 dưới 50 ms | In-memory LRU, TTL search 10 phút; suggestion 2 phút. |
| Cold search dưới 1 giây nếu upstream cho phép | 1 instance Innertube, session warm-up, không JS player, query lọc songs. |
| Hạn chế load | 512 cache entries, tối đa 25 kết quả, tối đa 4 truy vấn upstream đồng thời, single-flight gộp request giống nhau |
| UI nhanh | Debounce 300 ms, hủy request cũ ở UI, render metadata trước |
| Request lỗi | Timeout 4 giây mỗi upstream HTTP call, retry có kiểm soát ở UI, không cache lỗi |

Cache trong RAM, reset khi container restart; chỉ cache metadata tạm thời. Thư viện local dùng SQLite tích hợp của Mopidy-Local. Không gọi tiếp pagination tự động (trả tối đa số item ở trang đầu).

Đo thực tế trên server:

```bash
# Cài dependencies nếu muốn chạy test ngoài Docker, Node 22+
npm ci
npm test
npm run bench

# Kiểm tra API live (metadata only). Dùng từ khóa mới cho MISS.
API_URL="$BASE" npm run check:live -- 'nhạc acoustic'
curl -fsS "$BASE/api/v1/metrics"
docker stats --no-stream
```

Benchmark local dùng upstream mock nhưng chạy HTTP loopback thật. Live check dùng metadata API thật, do đó bị ảnh hưởng bởi upstream, IP, vùng mạng và thời gian warm-up. Xem `docs/TEST-REPORT.md`. Không khẳng định có thể đáp ứng <1s mọi lượt tìm kiếm.

## 6. Giới hạn và phụ thuộc

- YouTube.js và yt-dlp là API không chính thức, có thể đổi schema, rate-limit, lỗi theo vùng hoặc IP; không đảm bảo SLA. Không dùng cookie hoặc proxy để né hạn chế truy cập.
- Phát âm thanh YouTube qua yt-dlp chỉ dành cho mục đích cá nhân/nội bộ; tuân thủ điều khoản YouTube và pháp luật bản quyền tại nơi bạn sử dụng.
- Mopidy 3.x + mopidy-local từ gói Debian 13; cần `python3-standard-imghdr` cho Python 3.13 và extension `yt_bridge` (yt-dlp + Deno) cho phát YouTube.
- Web UI React được build trong Docker multi-stage; đảm bảo Node trong image build đủ điều kiện Vite (node:22-bookworm-slim hiện tại).

Tham khảo:
- https://github.com/LuanRT/YouTube.js
- https://ytjs.dev/api/youtubei.js/namespaces/Clients/classes/Music
- https://docs.mopidy.com/stable/reference/http/
- https://docs.mopidy.com/stable/reference/core/
- https://mopidy.com/ext/local/
