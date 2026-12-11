# JasaKita Backend

Backend marketplace jasa lokal berbasis **microservices dalam satu monorepo**.

## Arsitektur

```text
Frontend Next.js
       |
       v
API Gateway :4000
       |
       +--> auth-service     :4101
       +--> provider-service :4102
       +--> catalog-service  :4103
       +--> order-service    :4104
       +--> payment-service  :4105
       +--> search-service   :4106
       +--> notification-service :4107
       +--> review-service   :4108

Infrastructure:
PostgreSQL | Redis | RabbitMQ | MinIO
```

Setiap domain service memiliki proses, konfigurasi, health check, Dockerfile,
dan Prisma schema sendiri. Service tidak mengakses database service lain secara
langsung.

## Struktur Repository

```text
apps/
├── api-gateway/
└── services/
    ├── auth-service/
    ├── provider-service/
    ├── catalog-service/
    ├── order-service/
    ├── payment-service/
    ├── search-service/
    ├── notification-service/
    └── review-service/
packages/
├── contracts/          # Kontrak HTTP dan event berbasis Zod
├── service-kit/        # JWT, auth guard, broker, outbox, HTTP client
└── observability/      # Structured logger dan request ID
infra/
├── postgres/init.sql   # Database dan role per service
└── migrations/         # Docker image untuk job migration
docs/
├── architecture.md
├── api.md
├── decisions/          # ADR
└── runbooks/
docker-compose.yml
```

## Service

| Service | Tanggung jawab | Port |
|---|---|---:|
| API Gateway | Entry point publik, routing, timeout, request ID | 4000 |
| Auth | Register, login, JWT, identity dan role | 4101 |
| Provider | Profil, verifikasi, lokasi, availability provider | 4102 |
| Catalog | Kategori dan katalog layanan | 4103 |
| Order | Pembuatan order dan state machine order | 4104 |
| Payment | Payment intent, status pembayaran, webhook | 4105 |
| Search | Read model pencarian layanan/provider dari event | 4106 |
| Notification | Notifikasi in-app dari event lintas service | 4107 |
| Review | Review hanya untuk order selesai, rating provider | 4108 |

## Prasyarat

- Node.js 20+
- pnpm
- Docker Desktop (Windows: aktifkan fitur `VirtualMachinePlatform` dan
  `HypervisorPlatform`, lalu reboot — lihat runbook local development)
- Git

## Menjalankan Lokal

```powershell
corepack enable
pnpm install
Copy-Item .env.example .env
docker compose up --build
```

> Docker image dibangun dengan build context root monorepo agar dependency
> `workspace:*` (terutama `@jasakita/contracts`) dapat di-resolve. Migration
> `prisma migrate deploy` dijalankan oleh job `migrations` yang harus selesai
> sebelum service start; image aplikasi tidak menjalankan migration saat boot.
> `infra/postgres/init.sql` hanya dijalankan saat volume Postgres masih baru.
> Jika volume lama sudah ada sebelum service search/notification/review
> ditambahkan, jalankan `docker compose down -v` sekali agar database baru
> dibuat ulang (data lokal akan terhapus).

Infrastructure saja:

```powershell
docker compose up -d postgres redis rabbitmq minio
```

Generate Prisma Client dan jalankan migration untuk semua service:

```powershell
pnpm db:generate
pnpm db:migrate
```

Untuk menjalankan migration yang sudah ada tanpa membuat migration baru
(seperti di container/CI): `pnpm db:deploy`.

Setiap service memakai environment database sendiri
(`AUTH_DATABASE_URL`, `PROVIDER_DATABASE_URL`, `CATALOG_DATABASE_URL`,
`ORDER_DATABASE_URL`, `PAYMENT_DATABASE_URL`, `SEARCH_DATABASE_URL`,
`NOTIFICATION_DATABASE_URL`, `REVIEW_DATABASE_URL`) dan role database sendiri
(`jasakita_auth`, `jasakita_provider`, dan seterusnya). Role hanya dapat
mengakses database miliknya. Saat dijalankan lokal, service membaca file `.env`
di root monorepo secara otomatis; di Docker, nilai tersebut di-inject oleh
`docker-compose.yml`.

Password default pada `.env.example`, `docker-compose.yml`, dan
`infra/postgres/init.sql` hanya untuk development lokal. Staging dan production
wajib memakai secret manager serta rotasi credential.

## Environment

Gunakan [.env.example](./.env.example) sebagai template. Jangan commit file
`.env` asli atau secret staging/production.

Environment utama:

- `AUTH_DATABASE_URL`, `PROVIDER_DATABASE_URL`, `CATALOG_DATABASE_URL`,
  `ORDER_DATABASE_URL`, `PAYMENT_DATABASE_URL`, `SEARCH_DATABASE_URL`,
  `NOTIFICATION_DATABASE_URL`, `REVIEW_DATABASE_URL`
- `REDIS_URL`
- `MESSAGE_BROKER_URL`
- `JWT_SECRET`
- URL antar-service
- Konfigurasi MinIO/S3

## Endpoint Dasar

Semua endpoint publik melewati API Gateway.

```text
GET  /health
GET  /api/v1/auth/health
POST /api/v1/auth/register
POST /api/v1/auth/login
POST /api/v1/auth/refresh
POST /api/v1/auth/logout
GET  /api/v1/auth/me
GET  /api/v1/provider/health
POST /api/v1/provider/apply
GET  /api/v1/provider/me
PATCH /api/v1/provider/me
PUT  /api/v1/provider/me/availability
GET  /api/v1/provider/:id
PATCH /api/v1/provider/:id/verification        (ADMIN)
GET  /api/v1/catalog/health
GET  /api/v1/catalog/categories
POST /api/v1/catalog/categories                (ADMIN)
GET  /api/v1/catalog/services
GET  /api/v1/catalog/services/:id
POST /api/v1/catalog/services                  (PROVIDER)
PATCH /api/v1/catalog/services/:id             (OWNER/ADMIN)
DELETE /api/v1/catalog/services/:id            (OWNER/ADMIN)
GET  /api/v1/order/health
POST /api/v1/order/orders
GET  /api/v1/order/orders
GET  /api/v1/order/orders/:id
POST /api/v1/order/orders/:id/transitions
GET  /api/v1/payment/health
GET  /api/v1/payment/payments/:id
GET  /api/v1/payment/payments/order/:orderId
POST /api/v1/payment/webhooks/payment          (signature required)
GET  /api/v1/search/search/services
GET  /api/v1/search/search/providers
GET  /api/v1/notification/notifications
GET  /api/v1/notification/notifications/unread-count
PATCH /api/v1/notification/notifications/:id/read
POST /api/v1/review/reviews
GET  /api/v1/review/reviews/:id
GET  /api/v1/review/reviews/order/:orderId
GET  /api/v1/review/reviews/provider/:providerId
```

Webhook pembayaran harus dikirim dengan header
`x-payment-signature: HMAC-SHA256(rawBody, PAYMENT_WEBHOOK_SECRET)`.
Gateway meneruskan raw body agar signature tetap valid.

Contoh register:

```http
POST http://localhost:4000/api/v1/auth/register
Content-Type: application/json

{
  "name": "Budi",
  "email": "budi@example.com",
  "password": "password123"
}
```

## Development Commands

```powershell
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm format          # menulis ulang format
pnpm format:check    # verifikasi tanpa mengubah file
pnpm dev:gateway
pnpm dev:auth
pnpm dev:provider
pnpm dev:catalog
pnpm dev:order
pnpm dev:payment
pnpm dev:search
pnpm dev:notification
pnpm dev:review
```

## Kontrak dan Komunikasi

Kontrak publik berada di [packages/contracts](./packages/contracts), bukan
di dalam service tertentu. Event antar-service menggunakan schema berversi,
misalnya:

- `identity.user-registered.v1`
- `provider.profile-approved.v1`
- `catalog.service-updated.v1`
- `order.created.v1`
- `order.completed.v1`
- `payment.succeeded.v1`
- `payment.failed.v1`
- `review.created.v1`

RabbitMQ digunakan sebagai message broker. Untuk perubahan data yang harus
diikuti publikasi event, gunakan transactional outbox dan consumer idempotent.

## Status Implementasi

### Selesai (Tahap 0 dan Tahap 1 core transaction)

- Monorepo pnpm dengan workspace rekursif dan shared contracts
- Fastify API Gateway dengan routing, CORS/security headers, rate limit,
  timeout/error mapping, request ID, dan penerusan raw body untuk webhook
- Domain service terpisah dengan config tervalidasi, health/readiness, dan
  Dockerfile sendiri
- Auth: register, login, JWT, refresh token rotation, logout, `/me`, outbox
  `identity.user-registered.v1`
- Provider: apply, profile, public profile, availability, verifikasi admin,
  outbox event verifikasi
- Catalog: kategori, service CRUD dengan ownership check, outbox
  `catalog.service-updated.v1`
- Order: API order dengan ownership check, state machine
  `PENDING_PAYMENT` -> `PAID` -> `ACCEPTED` -> `IN_PROGRESS` -> `COMPLETED` ->
  `REVIEWED`, audit log, optimistic concurrency, outbox
- Payment: payment intent dari `order.created.v1`, webhook HMAC signature,
  ledger webhook idempotent, outbox `payment.succeeded.v1`/`payment.failed.v1`
- Integrasi order-payment event-driven melalui RabbitMQ dengan transactional
  outbox, consumer idempotent, retry koneksi, dan dead-letter queue
- Search: read model layanan/provider dari event catalog/provider/review,
  filter teks, kategori, provider, kota, dan rentang harga
- Notification: notifikasi in-app dari event identitas/provider/order/review,
  daftar notifikasi, unread count, dan tandai sudah dibaca
- Review: review hanya untuk order `COMPLETED` yang diterima lewat event,
  rating provider, serta event `review.created.v1` untuk order dan search
- Shared package `@jasakita/service-kit` (JWT, auth guard, broker, outbox,
  HTTP client) dan `@jasakita/observability` (logger, request ID)
- JWT divalidasi ketat: header `alg`/`typ`, claim, masa berlaku, dan `iat`
- RabbitMQ publish memakai confirm channel; consumer retry dengan exponential
  backoff lalu DLQ
- Database dan role terpisah per service, network internal, serta job migration
  terkontrol di Docker Compose
- Unit/contract test untuk state machine, signature, token, HTTP client, rating,
  notifikasi, dan schema event; CI lint/typecheck/test/build + Docker build

Dokumentasi: [arsitektur](./docs/architecture.md), [API](./docs/api.md),
[ADR](./docs/decisions/README.md), dan [runbook](./docs/runbooks/local-development.md).

### Berikutnya

- Integration test dengan PostgreSQL/RabbitMQ nyata dan E2E order-payment
- Observability lanjutan: metrics, tracing OpenTelemetry, alerting (ADR-0007)
- Circuit breaker dan replay tool otomatis untuk dead-letter queue
- TLS, secret manager, dan deployment automation per service
- Tahap 3: `chat-service` dan `admin-service` setelah kebutuhan bounded context
  jelas (jangan membuat service kosong hanya untuk memenuhi diagram)

## Prinsip Arsitektur

1. Service hanya mengakses database miliknya sendiri.
2. Gateway tidak mengandung business logic domain.
3. Perubahan status order hanya dilakukan oleh `order-service`.
4. Status pembayaran hanya dimiliki dan diubah oleh `payment-service`.
5. Komunikasi lintas service menggunakan API atau event yang terversi.
6. Consumer event harus idempotent.
7. Secret tidak boleh disimpan di repository.

## Branch dan Commit

- `main`: production
- `develop`: staging
- `feat/*`: feature branch

Gunakan Conventional Commits, contohnya:

```text
feat(auth): add refresh token rotation
fix(order): reject illegal status transition
chore(infra): add rabbitmq healthcheck
```

## License

Project internal JasaKita.

