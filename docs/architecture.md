# Arsitektur JasaKita Backend

Dokumen ini merangkum implementasi arsitektur microservices dalam monorepo.
Sumber kebenaran desain tetap
[`JasaKita-Microservices-Architecture-Guide.md`](../JasaKita-Microservices-Architecture-Guide.md).

## Prinsip

1. Setiap service adalah proses mandiri dengan konfigurasi, health check,
   Dockerfile, dan Prisma schema sendiri.
2. Data dimiliki satu service. Tidak ada akses langsung ke database service lain
   dan tidak ada import source code internal antar-service.
3. Kontrak publik (HTTP/Zod dan event) berada di `packages/contracts`.
4. Perubahan domain dan record outbox ditulis dalam satu transaksi lokal.
5. Consumer event harus idempotent karena broker dapat mengirim ulang pesan.
6. API Gateway hanya melakukan routing, keamanan dasar, timeout, dan request ID.
   Business logic dan authorization resource tetap di service pemilik.

## Topologi

```text
client
  |
  v
api-gateway :4000        (satu-satunya port publik)
  |  app network (internal)
  +--> auth-service          :4101
  +--> provider-service      :4102
  +--> catalog-service       :4103
  +--> order-service         :4104
  +--> payment-service       :4105
  +--> search-service        :4106
  +--> notification-service  :4107
  +--> review-service        :4108

data network:
  services <-> postgres | rabbitmq | redis | minio
```

Compose lokal tidak mem-publish port service domain ke host. Port infrastruktur
di-bind ke `127.0.0.1` hanya untuk kebutuhan developer.

## Kepemilikan data

| Service | Database | Data yang dimiliki |
|---|---|---|
| auth-service | `jasakita_auth` | user, credential, refresh token |
| provider-service | `jasakita_provider` | profil provider, verifikasi, availability |
| catalog-service | `jasakita_catalog` | kategori, layanan, harga |
| order-service | `jasakita_order` | order, snapshot harga/identitas, audit transisi |
| payment-service | `jasakita_payment` | payment intent, status, webhook ledger |
| search-service | `jasakita_search` | read model pencarian |
| notification-service | `jasakita_notification` | notifikasi in-app |
| review-service | `jasakita_review` | review dan rating |

Setiap role database hanya dapat `CONNECT` ke database miliknya
(`infra/postgres/init.sql`). Migration dijalankan oleh job `migrations` sebelum
service start; image aplikasi tidak menjalankan migration saat boot.

## Komunikasi

### Sinkron

Dipakai untuk kebutuhan request-response langsung, misalnya order-service
mengambil snapshot layanan dari catalog-service. Semua panggilan memakai
`fetchJson` dari `@jasakita/service-kit`:

- timeout eksplisit,
- retry hanya untuk GET/operasi idempotent,
- exponential backoff + jitter dan batas percobaan.

### Asinkron

Event memakai envelope berversi:

```json
{
  "eventId": "uuid",
  "eventType": "order.created.v1",
  "version": 1,
  "producer": "order-service",
  "occurredAt": "2026-01-01T00:00:00.000Z",
  "correlationId": "optional",
  "data": {}
}
```

Registry tipe event dan schema Zod berada di
`packages/contracts/src/events/registry.ts`.

Alur utama order-payment:

1. order-service menyimpan order + outbox `order.created.v1` dalam satu
   transaksi.
2. Outbox worker menerbitkan event setelah broker memberi ack.
3. payment-service membuat payment intent secara idempotent.
4. Webhook pembayaran diverifikasi signature dan dicatat di ledger.
5. payment-service menerbitkan `payment.succeeded.v1` / `payment.failed.v1`.
6. order-service memproses event secara idempotent dan mengubah status order.
7. Event lanjutan (`order.completed.v1`, `review.created.v1`) memperbarui
   notification dan search read model.

## Shared packages

| Package | Isi |
|---|---|
| `@jasakita/contracts` | schema HTTP, event registry, tipe publik |
| `@jasakita/service-kit` | JWT, auth guard, broker, outbox, HTTP client, envelope |
| `@jasakita/observability` | structured logger dan request ID |

Package ini hanya berisi infrastructure/tooling lintas service, bukan domain
milik salah satu service.

## Reliability

- Publish memakai RabbitMQ confirm channel; outbox hanya ditandai terkirim
  setelah broker ack.
- Consumer gagal di-retry lewat delay queue dengan exponential backoff, lalu
  masuk DLQ (`<queue>.dlq`) setelah batas percobaan. Routing dead-letter per
  antrean memakai key `dlq.<queue>` (hindari fan-out).
- Consumer menyimpan processed event untuk idempotensi.
- Health check: `/health` (liveness) dan `/ready` (readiness database). Gateway
  mengekspos `/metrics` dan memproxy `/api/v1/<service>/metrics` Prometheus yang
  dilindungi `METRICS_TOKEN` (disembunyikan bila token tidak diset).
- Gateway: CORS, request ID, rate limit global + limit khusus auth sensitif,
  `trustProxy` opsional (aktifkan hanya di belakang reverse proxy tepercaya), dan
  circuit breaker upstream.
- Graceful shutdown menutup HTTP server, broker, outbox, dan Prisma.

## Future work

Sesuai guide, `chat-service` dan `admin-service` belum dibuat karena belum ada
kebutuhan bounded context yang jelas. Observability dasar (metrics/OTel hook)
sudah ada di kode, tetapi collector/dashboard/alerting production dan replay tool
DLQ masih backlog.
