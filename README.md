# Mopidy + YouTube.js Search Core

Backend headless dành cho server Linux 2 vCPU / 2 GB RAM. Không kèm Web UI — frontend của bạn dùng REST + SSE. Hai container: Fastify (Node.js), Mopidy (GStreamer + ALSA). Không cần Redis, MongoDB, Elasticsearch hoặc MPV.

## Phạm vi

- YouTube.js (`youtubei.js`) chỉ tìm **metadata** YouTube Music: bài hát, ảnh bìa, nghệ sĩ, thời lượng, ID và URL để mở trình phát chính thức của YouTube. Có autocomplete.
- Mopidy phát nhạc **local được phép sử dụng** qua card âm thanh máy chủ, quản lý hàng đợi và âm lượng. Không trích xuất audio từ YouTube, không chuyển URL YouTube thành luồng audio độc lập; API hàng đợi chỉ chấp nhận URI nhạc đã scan vào thư viện local.
- Hai tác vụ độc lập để lỗi từ YouTube không làm dừng nhạc local. Có thể phát triển UI riêng dựa trên contract dưới đây.

## Kiến trúc

```
Web UI tự phát triển (React / Vite / Next.js)
    │ REST + SSE (Bearer token; HTTPS qua reverse proxy)
    ▼
Fastify :8090 ── SearchService ── LRU TTL ── YouTube.js metadata
    │
    ├─ /api/v1/library, /queue, /player ── JSON-RPC ── Mopidy :6680 (internal)
    └─ /api/v1/events ── 1 WebSocket tới Mopidy, nhiều SSE client
                                            │ GStreamer
                                            ▼
                                        ALSA /dev/snd
```

## 1. Cài đặt Docker (không ảnh hưởng Airwave đang chạy)

Yêu cầu: Linux x86_64/arm64, Docker + Compose v2, card âm thanh đã được host nhận diện, kết nối tới registry và YouTube. Port host mặc định 8090, không trùng Airwave 8181. Lệnh chạy trong thư mục chứa `compose.yaml`.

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

- `ALSA_DEVICE=default`, hoặc ví dụ `ALSA_DEVICE=plughw:1,0` (số card và device phải dựa trên kết quả `aplay -l`).
- `AUDIO_GID` bằng group số thực tế của device trên host (thường 29).
- `MUSIC_DIR=./music` hoặc đường dẫn thư viện nhạc được phép sử dụng.
- `BIND_ADDRESS=127.0.0.1` để dùng SSH tunnel / reverse proxy. Có thể đặt IP LAN cụ thể nếu bạn chủ động cấu hình firewall và HTTPS; không public Mopidy.

```bash
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 api mopidy
curl -fsS http://127.0.0.1:8090/healthz
```

Mopidy container không publish port 6680 ra host. Module stream không được bật; không có proxy JSON-RPC tùy ý. API container và Mopidy container giới hạn 512 MiB RAM / 1 CPU mỗi container, có thể chỉnh nếu cần. Đây là ngân sách tài nguyên cấu hình, không phải số RAM đo thực tế trên server.

## 2. Xác nhận card âm thanh và thư viện

```bash
docker compose exec mopidy aplay -l
docker compose exec mopidy aplay -L
# Scan khi thêm hoặc xóa file trong thư mục nhạc local:
docker compose exec mopidy mopidy --config /etc/mopidy/mopidy.conf local scan
```

Nếu không nghe âm thanh, dừng playback trước khi kiểm tra thiết bị. Không gỡ Airwave tự động; nếu tiến trình khác đang giữ thiết bị ALSA độc quyền, bạn cần tạm dừng tiến trình đó. ALSA có thể sử dụng card khác nhau tùy host.

```bash
# Xem tiến trình giữ card; chạy trên host nếu có fuser:
sudo fuser -v /dev/snd/*

# Test tone (nhỏ âm lượng loa trước khi chạy; sửa ALSA_DEVICE đúng thiết bị)
docker compose exec mopidy speaker-test -D plughw:1,0 -t sine -f 440 -l 1
# Ctrl+C nếu cần dừng.
```

Muốn đổi thiết bị: sửa `ALSA_DEVICE` trong .env rồi chạy `docker compose up -d mopidy`. Mặc định âm lượng Mopidy 50%; có thể điều chỉnh từ API.

## 3. Gọi API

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

Xem [API contract](docs/API.md) và [ví dụ tích hợp frontend](docs/frontend-client.js). Mọi API ngoại trừ healthz yêu cầu bearer token. Không hardcode token trong frontend bundle hoặc localStorage. Khi public frontend, dùng session authentication trên reverse proxy/server-side BFF và chỉ định token từ backend; dùng TLS.

## 4. Mục tiêu hiệu năng (SLO)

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

## 5. Dùng UI từ máy Windows / điện thoại

Với bind localhost (mặc định), có thể thử từ Windows bằng SSH tunnel:

```powershell
ssh -L 8090:127.0.0.1:8090 user@SERVER_IP
```

Sau đó dùng API URL `http://localhost:8090`. Nếu dev frontend ở một port khác, dùng Vite proxy /api/v1 và /healthz (same origin), không tự mở wildcard CORS. Khi triển khai thật dùng reverse proxy có HTTPS, xác thực, giới hạn rate, không log authorization hay token. SSE cần tắt response buffering (Nginx: `proxy_buffering off;`).

## 6. Giới hạn và phụ thuộc

- YouTube.js là API không chính thức và có thể đổi schema, rate-limit, lỗi theo vùng hoặc IP; không đảm bảo SLA. Không dùng cookie hoặc proxy để né hạn chế truy cập. 
- Dùng API metadata và trình phát chính thức đúng điều khoản YouTube; dự án không tải hay tách audio YouTube.
- Chọn Mopidy 3.x từ gói Debian 13 và plugin local tương thích của Debian; không bắt buộc Mopidy 4. Không cài Iris hay Web UI mặc định.
- Chưa chạy container thật tại môi trường tạo source vì không có Docker và /dev/snd. Cần xác nhận playback phần cứng trên server của bạn.

Tham khảo:
- https://github.com/LuanRT/YouTube.js
- https://ytjs.dev/api/youtubei.js/namespaces/Clients/classes/Music
- https://docs.mopidy.com/stable/reference/http/
- https://docs.mopidy.com/stable/reference/core/
- https://mopidy.com/ext/local/
