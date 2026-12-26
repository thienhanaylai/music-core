# Mopidy + YouTube.js Search Core

Backend + **Web UI React** dành cho server Linux 2 vCPU / 2 GB RAM. Hai container: Fastify (Node.js) phục vụ Web UI + REST + SSE, và Mopidy (GStreamer + ALSA) phát nhạc local. Không cần Redis, MongoDB, Elasticsearch hoặc MPV.

## Tính năng

- **Web UI React (Vite)** hiện đại, responsive, có sẵn tại `http://<BIND_ADDRESS>:8090/`:
  - Đăng nhập bằng API token qua cookie `HttpOnly` + `SameSite=Strict` (không lưu token trong localStorage hay bundle frontend).
  - Tìm kiếm YouTube Music metadata: bài hát, nghệ sĩ, album, thumbnail, thời lượng; gợi ý autocomplete; mở link chính thức YouTube để nghe.
  - Quản lý hàng đợi nhạc local, phát/tạm dừng/dừng/bài trước/bài sau, tua, âm lượng, lặp lại/ngẫu nhiên/tự xoá.
  - Cập nhật trạng thái realtime qua SSE, đồng bộ player ~1 giây/lần khi SSE tạm gián đoạn.
  - Giao diện responsive cho máy tính, tablet và điện thoại.
- **YouTube.js (`youtubei.js`)** chỉ tìm **metadata** YouTube Music. Không trích xuất audio từ YouTube, không chuyển URL YouTube thành luồng audio độc lập.
- **Mopidy** phát nhạc **local được phép sử dụng** qua card âm thanh máy chủ, quản lý hàng đợi và âm lượng. API hàng đợi chỉ chấp nhận URI nhạc đã scan vào thư viện local (`local:track:...`).
- Hai tác vụ độc lập để lỗi từ YouTube không làm dừng nhạc local.

## Kiến trúc

```
Web UI React (Vite) + REST/SSE client
    │  Cookie phiên HttpOnly hoặc Bearer token
    ▼
Fastify :8090 ── SearchService ── LRU TTL ── YouTube.js metadata
    │
    ├─ /api/v1/library, /queue, /player ── JSON-RPC ── Mopidy :6680 (internal)
    ├─ /api/v1/events ── 1 WebSocket tới Mopidy, nhiều SSE client
    ├─ /api/v1/login /logout /session ── cookie HttpOnly
    └─ / (public/index.html + assets) ── Web UI React đã build
                                            │ GStreamer
                                            ▼
                                        ALSA /dev/snd
```

## 1. Cài đặt Docker

Yêu cầu: Linux x86_64/arm64, Docker + Compose v2, card âm thanh đã được host nhận diện, kết nối tới registry, npm và YouTube. Port host mặc định 8090. Lệnh chạy trong thư mục chứa `compose.yaml`.

```bash
cp .env.example .env
# Cài token ngẫu nhiên, không dùng CHANGE_ME
sed -i "s/^API_TOKEN=.*/API_TOKEN=$(openssl rand -hex 32)/" .env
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

Mở `http://<BIND_ADDRESS>:8090/` trên trình duyệt (cùng LAN nếu bind IP LAN).

1. Nhập **API token** trong `/opt/music-core/.env` để đăng nhập. Ví dụ lấy token trên server:
   ```bash
   sudo grep ^API_TOKEN=/opt/music-core/.env
   ```
   Đăng nhập thành công sẽ tạo cookie phiên `HttpOnly; SameSite=Strict` (không lưu token trong localStorage).
2. Tab **Khám phá**: tìm metadata YouTube Music, gợi ý autocomplete khi nhập; kết quả hiển thị dạng danh sách gọn kèm nút **Mở YouTube** (trình phát chính thức).
3. Tab **Thư viện local**: tìm file đã scan, bấm **Phát ngay** hoặc **Thêm vào hàng đợi**; nhạc phát trực tiếp ra loa server.
4. Panel **Hàng đợi** bên phải: xem/thêm/xoá bài, bật **Lặp lại / Ngẫu nhiên / Tự xoá**.
5. Thanh phát dưới cùng: play/pause/dừng/bài trước/bài sau, tua, âm lượng, trạng thái realtime.

### Phát triển frontend (tuỳ chọn)

```bash
cd frontend
npm ci
npm run dev   # Vite :5173, proxy /api + /healthz sang API local :8090
npm run build # build vào frontend/dist
```

Frontend nằm trong `frontend/` (React 19 + Vite). Source backend nằm trong `src/`; static build được serve bởi Fastify tại `/` và `/assets/*`.

## 4. Gọi API trực tiếp

```bash
set -a; . ./.env; set +a
BASE="http://127.0.0.1:${PORT:-8090}"
AUTH="Authorization: Bearer $API_TOKEN"

curl -fsS -H "$AUTH" "$BASE/api/v1/ready"

# Search YouTube Music metadata
curl -sS -G -H "$AUTH" "$BASE/api/v1/search" \
  --data-urlencode 'q=nhạc acoustic' --data-urlencode 'limit=15'

# Gợi ý khi nhập
curl -sS -G -H "$AUTH" "$BASE/api/v1/suggest" \
  --data-urlencode 'q=nhạc ac' --data-urlencode 'limit=8'

# Search thư viện được phép phát local
curl -sS -G -H "$AUTH" "$BASE/api/v1/library/search" \
  --data-urlencode 'q=sample'
```

Dùng URI `local:track:...` có trong kết quả library/search để queue. Không dùng video ID YouTube hoặc URL bên ngoài làm URI phát.

```bash
# Thay bằng URI thực trả về bởi local search
curl -fsS -H "$AUTH" -H 'Content-Type: application/json' \
  -X POST "$BASE/api/v1/queue" -d '{"uri":"local:track:sample.wav"}'
curl -fsS -H "$AUTH" -H 'Content-Type: application/json' \
  -X POST "$BASE/api/v1/player/play" -d '{}'
curl -fsS -H "$AUTH" "$BASE/api/v1/player"
curl -fsS -H "$AUTH" -X PUT -H 'Content-Type: application/json' \
  "$BASE/api/v1/player/volume" -d '{"volume":35}'
```

Xem [API contract](docs/API.md) và [ví dụ tích hợp frontend](docs/frontend-client.js). Mọi API ngoài healthz/login yêu cầu bearer token hoặc cookie phiên hợp lệ. Không hardcode token trong frontend bundle hoặc localStorage. Khi public frontend, dùng HTTPS/ reverse proxy; SSE cần tắt response buffering (Nginx: `proxy_buffering off;`).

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
API_TOKEN="$API_TOKEN" API_URL="$BASE" npm run check:live -- 'nhạc acoustic'
curl -fsS -H "$AUTH" "$BASE/api/v1/metrics"
docker stats --no-stream
```

Benchmark local dùng upstream mock nhưng chạy HTTP loopback thật. Live check dùng metadata API thật, do đó bị ảnh hưởng bởi upstream, IP, vùng mạng và thời gian warm-up. Xem `docs/TEST-REPORT.md`. Không khẳng định có thể đáp ứng <1s mọi lượt tìm kiếm.

## 6. Giới hạn và phụ thuộc

- YouTube.js là API không chính thức và có thể đổi schema, rate-limit, lỗi theo vùng hoặc IP; không đảm bảo SLA. Không dùng cookie hoặc proxy để né hạn chế truy cập.
- Dùng API metadata và trình phát chính thức đúng điều khoản YouTube; dự án không tải hay tách audio YouTube.
- Mopidy 3.x + mopidy-local từ gói Debian 13; cần `python3-standard-imghdr` cho Python 3.13. Không cài Iris hay Web UI mặc định của Mopidy.
- Web UI React được build trong Docker multi-stage; đảm bảo Node trong image build đủ điều kiện Vite (node:22-bookworm-slim hiện tại).

Tham khảo:
- https://github.com/LuanRT/YouTube.js
- https://ytjs.dev/api/youtubei.js/namespaces/Clients/classes/Music
- https://docs.mopidy.com/stable/reference/http/
- https://docs.mopidy.com/stable/reference/core/
- https://mopidy.com/ext/local/
