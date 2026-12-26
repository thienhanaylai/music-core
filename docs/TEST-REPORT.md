# Kết quả kiểm thử — 26/12/2026

## Môi trường & giới hạn

- Node.js v24.24.0 trong môi trường xây dựng; Dockerfile dùng Node 22.
- Fastify 5.12.10, youtubei.js 18.3.0, package-lock.json cố định dependencies.
- Không có Docker / Podman và không có /dev/snd tại môi trường kiểm thử. Chưa kiểm tra build Compose, chạy Mopidy thật, audio hardware hoặc mức dùng RAM của cả stack 2 GB. Client RPC kiểm thử qua HTTP mock.
- Các phép đo chỉ là điểm đo tại môi trường này; không phải SLA, không phải điều kiện mạng của server người dùng.

## Kiểm tra tự động

`npm test`: 7/7 pass.

- TTL/LRU expiry, eviction.
- Gộp truy vấn giống nhau, normalize UTF-8, cached results.
- Hạn chế số upstream requests, lỗi không bị cache.
- Chuẩn hóa metadata và suggestions.
- Local-only playback validation (từ chối URL bên ngoài và directory traversal).
- HTTP route test: auth, cache, suggest, queue, input, playback controls.
- HTTP JSON-RPC adapter với local mock.

`npm audit --omit=dev`: 0 vulnerabilities theo cơ sở dữ liệu tại lúc kiểm tra. File YAML Compose được parse bằng PyYAML; JavaScript được kiểm tra syntax.

## Benchmark A — cached search (mock upstream, real HTTP localhost)

300 request, pre-warmed (30 requests), payload 15 items:

| Metric | Kết quả |
|---|---:|
| p50 | 0.558 ms |
| p95 | 1.035 ms |
| p99 | 1.967 ms |
| Max | 3.905 ms |
| RSS của process benchmark | 82 MB |

Đạt mục tiêu p95 < 50 ms trong phép đo này. RSS gồm Fastify + benchmark/mock; không gồm Mopidy và không đại diện cho peak lúc YouTube.js parse upstream.

## Benchmark B — YouTube Music metadata thật, trực tiếp provider

Session init: 3731 ms (làm nóng nền).
3 truy vấn mới sau warm-up, mỗi truy vấn tối đa 10 metadata items:

| Query sample | Thời gian | Items |
|---|---:|---:|
| nhạc acoustic | 450 ms | 10 |
| nhạc thư giãn | 478 ms | 10 |
| piano instrumental | 472 ms | 10 |
| Autocomplete: nhạc ac | 83 ms | 6 |

Lần thử ban đầu có session cold: search 4670 ms, suggest 98 ms. Trước khi bật khởi tạo session local, một lần thử timeout.

## Benchmark C — API thật, HTTP loopback + YouTube Music upstream

Fastify đang chạy tại localhost, bearer token, query nhạc jazz thư giãn (15 items):

| Endpoint | Cache | Client roundtrip | Server service time | Items |
|---|---|---:|---:|---:|
| search | MISS | 2956 ms | 2928.628 ms | 15 |
| search | HIT | 4 ms | 0.059 ms | 15 |
| suggest | MISS | 93 ms | 90.054 ms | 2 |
| suggest | HIT | 3 ms | 0.067 ms | 2 |

Tất cả HTTP 200. Chỉ truy xuất metadata, không tải hoặc phát audio YouTube.

Kết luận: cache đạt mục tiêu trong bài test; upstream search có lúc dưới 1 giây, nhưng không luôn đạt. Autocomplete hoạt động; latency mạng, upstream, timeout và tài nguyên server thực tế có thể khiến kết quả khác đi. Docker và playback loa cần xác nhận riêng.
