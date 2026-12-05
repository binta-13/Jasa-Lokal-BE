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
    └── payment-service/
packages/
└── contracts/          # Kontrak HTTP dan event berbasis Zod
infra/
└── postgres/init.sql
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

## Prasyarat

- Node.js 20+
- pnpm
- Docker Desktop
- Git

## Menjalankan Lokal

```powershell
pnpm install
Copy-Item .env.example .env
docker compose up --build
```

Infrastructure saja:

```powershell
docker compose up -d postgres redis rabbitmq minio
```

Generate Prisma Client dan jalankan migration:

```powershell
pnpm --filter @jasakita/auth-service db:generate
pnpm --filter @jasakita/auth-service db:migrate
```

## Environment

Gunakan [.env.example](./.env.example) sebagai template. Jangan commit file
`.env` asli atau secret staging/production.

Environment utama:

- `AUTH_DATABASE_URL`, `PROVIDER_DATABASE_URL`, `CATALOG_DATABASE_URL`,
  `ORDER_DATABASE_URL`, `PAYMENT_DATABASE_URL`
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
GET  /api/v1/provider?city=&q=&category=&categoryId=&sort=rating|newest&page=1&limit=20   (publik, hanya VERIFIED)
GET  /api/v1/provider/categories   (publik: kategori yang punya provider VERIFIED + jumlahnya)
GET  /api/v1/provider/:id          (publik, hanya VERIFIED)
PUT  /api/v1/provider/me/categories   body: { "categoryIds": ["<uuid>", ...] }
POST /api/v1/provider/apply
GET  /api/v1/provider/me
PATCH /api/v1/provider/me
PUT  /api/v1/provider/me/availability
GET  /api/v1/catalog/health
GET  /api/v1/order/health
GET  /api/v1/payment/health
```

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

## Autentikasi (Cookie httpOnly)

Token **tidak pernah** dikirim di body response. Register, login, dan refresh
membalas `{ data: { user } }` dan memasang dua cookie `httpOnly`:

| Cookie | Isi | Path | Umur |
|---|---|---|---|
| `jk_access_token` | JWT access token | `/` | 15 menit |
| `jk_refresh_token` | Refresh token acak (DB hanya menyimpan hash) | `/api/v1/auth` | `REFRESH_TOKEN_TTL_DAYS` (default 7 hari) |

Alur di frontend:

1. Semua request ke gateway memakai `credentials: "include"` (fetch) atau
   `withCredentials: true` (axios). Jangan menyimpan token di `localStorage`
   atau state JS.
2. Jika API membalas `401`, panggil `POST /api/v1/auth/refresh` sekali, lalu
   ulangi request. Jika refresh juga `401`, arahkan user ke halaman login.
3. Logout: `POST /api/v1/auth/logout` (mencabut refresh token, menghapus cookie).

Refresh token dirotasi setiap kali dipakai. Jika refresh token lama dipakai
ulang (indikasi pencurian), semua sesi user tersebut dicabut.

Gateway mengaktifkan CORS dengan `credentials: true` untuk origin di
`CORS_ORIGIN`, meneruskan header `Cookie` ke service dan `Set-Cookie` ke
browser, serta menolak request non-GET dari origin yang tidak diizinkan.
Header `Authorization: Bearer` tetap diterima untuk klien non-browser.

## Development Commands

```powershell
pnpm build
pnpm typecheck
pnpm dev:gateway
pnpm dev:auth
pnpm dev:provider
pnpm dev:catalog
pnpm dev:order
pnpm dev:payment
```

## Kontrak dan Komunikasi

Kontrak publik berada di [packages/contracts](./packages/contracts), bukan
di dalam service tertentu. Event antar-service menggunakan schema berversi,
misalnya:

- `identity.user-registered.v1`
- `order.created.v1`
- `payment.succeeded.v1`
- `payment.failed.v1`

RabbitMQ digunakan sebagai message broker. Untuk perubahan data yang harus
diikuti publikasi event, gunakan transactional outbox dan consumer idempotent.

## Status Implementasi

### Selesai

- Monorepo pnpm dengan workspace rekursif
- Fastify API Gateway
- Domain service terpisah dan Dockerfile per service
- Health dan readiness endpoint
- Prisma schema terpisah per service
- Shared contracts dengan Zod
- PostgreSQL, Redis, RabbitMQ, dan MinIO untuk development lokal
- Auth register/login dengan password hashing dan JWT
- Sesi berbasis httpOnly cookie, refresh token rotation, dan logout
- CORS gateway dengan credentials dan penerusan cookie
- Provider apply, profile, public profile, dan availability
- Catalog category/service CRUD dengan Prisma
- Docker Prisma Client generation dan service database environment
- Order state machine dasar

### Berikutnya

- Gateway authorization dan identity propagation penuh
- Catalog ownership check dan authorization penuh
- Order API dengan ownership check
- Payment gateway sandbox dan webhook signature verification
- RabbitMQ event publisher/consumer
- Transactional outbox
- Review, chat, notification, dan admin service
- Unit, integration, contract, dan end-to-end test
- CI/CD, observability, tracing, dan deployment automation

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

