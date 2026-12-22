# JasaKita — Microservices Architecture & Project Setup Guide

> Revisi arsitektur: JasaKita menggunakan **Microservices Architecture dalam satu monorepo**. Setiap domain backend menjadi aplikasi/service yang dapat dijalankan, diuji, dikonfigurasi, dan di-deploy secara independen. Monorepo hanya menyatukan source code dan tooling; bukan berarti seluruh backend menjadi satu aplikasi.

## 1. Keputusan arsitektur

### Target

- Frontend: Next.js App Router, TypeScript, Tailwind CSS
- API Gateway/BFF: Node.js, Fastify, TypeScript
- Domain services: Node.js, Fastify, TypeScript
- Database: PostgreSQL + Prisma
- Cache: Redis
- Message broker: RabbitMQ (atau NATS; pilih satu dan standarkan)
- Shared contracts: Zod + TypeScript
- Package manager: pnpm workspace
- Testing: Vitest, Playwright
- Infrastructure: Docker Compose, MinIO (local object storage), GitHub Actions

### Arsitektur yang dipilih

JasaKita menggunakan **distributed microservices**, bukan satu backend yang hanya dipisahkan menjadi folder/module.

Karakteristik wajib:

1. Setiap service merupakan proses aplikasi tersendiri dan mempunyai entry point, port, konfigurasi, health check, test, Dockerfile, serta pipeline deployment sendiri.
2. Setiap service memiliki data yang menjadi tanggung jawabnya sendiri. Service lain tidak boleh membaca atau menulis tabel milik service tersebut secara langsung.
3. Komunikasi antar-service dilakukan melalui API atau event yang terdokumentasi.
4. Tidak ada import kode internal service lain. Kode lintas service yang boleh dibagikan dibatasi pada kontrak publik dan tooling.
5. Kegagalan satu service tidak boleh otomatis menjatuhkan seluruh service lain.
6. API Gateway tidak menyimpan business logic domain.
7. Setiap service dapat dirilis tanpa harus merilis semua service lain, selama kontraknya kompatibel.

> Catatan: Monorepo dan microservices bukan dua hal yang bertentangan. Monorepo adalah strategi pengelolaan repository; microservices adalah strategi pemisahan aplikasi dan runtime.

## 2. Diagram arsitektur

```text
                         Browser / Mobile
                                |
                                v
                       apps/web (Next.js)
                                |
                         HTTPS / REST
                                |
                                v
                     apps/api-gateway (BFF)
                       /       |        \
                      /        |         \
                     v         v          v
               auth-service  catalog   provider
                     |         |          |
                     v         v          v
                 auth_db   catalog_db  provider_db
                      \        |         /
                       \       |        /
                         Message Broker
                         (RabbitMQ/NATS)
                         /      |       \
                        v       v        v
                  order-service payment-service notification
                        |          |
                        v          v
                     order_db   payment_db

       search-service   chat-service   review-service   admin-service
             |               |               |               |
          search_db        chat_db         review_db       admin_db
             \_______________|_______________|_______________/
                             |
                      Event consumers

 Shared infrastructure:
 - Redis: cache, rate-limit state, short-lived data/queues as appropriate
 - MinIO/S3: object/file storage
 - OpenTelemetry + centralized logs/metrics/traces
 - packages/contracts: public API and event schemas only
```

Gateway boleh melakukan authentication forwarding, routing, rate limiting, request ID propagation, dan response composition ringan. Gateway tidak boleh memutuskan aturan bisnis order, pembayaran, review, atau provider.

## 3. Batas tanggung jawab service

| Service | Tanggung jawab dan data yang dimiliki |
|---|---|
| `auth-service` | Registrasi, login, session/refresh token, credential, role dan identity |
| `provider-service` | Profil penyedia, verifikasi, lokasi, jam kerja, availability |
| `catalog-service` | Kategori dan katalog layanan, deskripsi, atribut layanan |
| `search-service` | Index pencarian, filter, geospatial query, sinkronisasi read model dari event |
| `order-service` | Pembuatan order, lifecycle/state machine, harga snapshot, audit log order |
| `payment-service` | Payment intent, transaksi pembayaran, webhook, refund dan rekonsiliasi |
| `chat-service` | Conversation, message, attachment metadata, realtime delivery |
| `review-service` | Rating dan review yang merujuk order selesai |
| `admin-service` | Moderasi, workflow admin, laporan dan audit aktivitas admin |
| `notification-service` | Email/push/in-app notification dan delivery status |

### Aturan ownership

- `order-service` menyimpan snapshot nama layanan, harga, dan identitas pihak pada saat order dibuat. Jangan melakukan join lintas database.
- `payment-service` adalah satu-satunya pemilik status transaksi pembayaran. `order-service` menerima hasil pembayaran melalui event/API yang tervalidasi.
- `review-service` memvalidasi kelayakan review melalui kontrak/event dari order, bukan query langsung ke `order_db`.
- `search-service` boleh menyimpan salinan data untuk kebutuhan pencarian. Data tersebut adalah read model yang dibangun dari event, bukan database utama domain lain.
- `admin-service` tidak boleh menjadi jalan pintas untuk mengubah tabel service lain. Perubahan harus melalui API atau command/event resmi milik service tersebut.

## 4. Struktur monorepo

Gunakan glob workspace rekursif. Konfigurasi `apps/*` saja tidak mencakup folder bertingkat seperti `apps/services/*`.

```text
jasakita/
├── apps/
│   ├── web/
│   ├── api-gateway/
│   └── services/
│       ├── auth-service/
│       ├── provider-service/
│       ├── catalog-service/
│       ├── search-service/
│       ├── order-service/
│       ├── payment-service/
│       ├── chat-service/
│       ├── review-service/
│       ├── admin-service/
│       └── notification-service/
├── packages/
│   ├── contracts/
│   │   └── src/
│   │       ├── http/
│   │       ├── events/
│   │       ├── schemas/
│   │       └── index.ts
│   ├── observability/
│   ├── config/
│   └── tooling/
├── infra/
│   ├── docker/
│   ├── k8s/                 # Tambahkan saat deployment membutuhkan Kubernetes
│   └── scripts/
├── docs/
│   ├── architecture/
│   ├── api/
│   ├── decisions/
│   └── runbooks/
├── .github/workflows/
├── docker-compose.yml
├── pnpm-workspace.yaml
├── package.json
├── pnpm-lock.yaml
├── tsconfig.base.json
└── README.md
```

### Struktur satu domain service

```text
apps/services/order-service/
├── src/
│   ├── modules/
│   │   └── orders/
│   │       ├── domain/
│   │       │   ├── order.entity.ts
│   │       │   ├── order-status.ts
│   │       │   └── order.errors.ts
│   │       ├── application/
│   │       │   ├── create-order.usecase.ts
│   │       │   ├── get-order.usecase.ts
│   │       │   └── transition-order.usecase.ts
│   │       ├── infrastructure/
│   │       │   ├── prisma-order.repository.ts
│   │       │   └── order-event.publisher.ts
│   │       └── presentation/
│   │           ├── order.routes.ts
│   │           ├── order.controller.ts
│   │           └── order.schema.ts
│   ├── plugins/
│   ├── config/
│   ├── shared/              # Hanya helper internal service ini
│   ├── app.ts
│   └── server.ts
├── prisma/
│   ├── schema.prisma
│   └── migrations/
├── tests/
│   ├── unit/
│   └── integration/
├── Dockerfile
├── tsconfig.json
└── package.json
```

Gunakan pola serupa untuk service lain, tetapi jangan memaksakan folder/file kosong. Struktur internal service boleh berkembang sesuai kompleksitas domain.

## 5. Konfigurasi pnpm workspace

`pnpm-workspace.yaml`:

```yaml
packages:
  - "apps/*"
  - "apps/services/*"
  - "packages/*"
```

Root `package.json`:

```json
{
  "name": "jasakita",
  "private": true,
  "packageManager": "pnpm@9.15.0",
  "scripts": {
    "dev:web": "pnpm --filter @jasakita/web dev",
    "dev:gateway": "pnpm --filter @jasakita/api-gateway dev",
    "dev:auth": "pnpm --filter @jasakita/auth-service dev",
    "dev:provider": "pnpm --filter @jasakita/provider-service dev",
    "dev:catalog": "pnpm --filter @jasakita/catalog-service dev",
    "dev:order": "pnpm --filter @jasakita/order-service dev",
    "dev:payment": "pnpm --filter @jasakita/payment-service dev",
    "build": "pnpm -r build",
    "lint": "pnpm -r lint",
    "typecheck": "pnpm -r typecheck",
    "test": "pnpm -r test",
    "format": "prettier --write .",
    "format:check": "prettier --check ."
  },
  "devDependencies": {
    "prettier": "^3.4.2",
    "typescript": "^5.7.2"
  }
}
```

Jangan menggunakan satu script `dev` yang diam-diam menjalankan semua service tanpa kontrol. Untuk development lokal, sediakan script pilihan atau gunakan Docker Compose profile. Script `dev:all` boleh ditambahkan jika memang dibutuhkan dan resource komputer mencukupi.

Setiap package harus memiliki nama unik, misalnya:

- `@jasakita/web`
- `@jasakita/api-gateway`
- `@jasakita/auth-service`
- `@jasakita/order-service`
- `@jasakita/payment-service`
- `@jasakita/contracts`

Jangan memberi nama `@jasakita/api` kepada `auth-service`, karena nama itu membuat identitas package tidak sesuai tanggung jawabnya.

## 6. API Gateway

Gateway adalah satu-satunya entry point publik untuk API aplikasi (kecuali endpoint internal/operasional yang sengaja dibatasi).

Tanggung jawab gateway:

- Routing request ke service yang tepat.
- Validasi autentikasi awal dan meneruskan identity context secara aman.
- Rate limiting dan request size limit.
- CORS, security headers, request/correlation ID.
- Response composition ringan untuk kebutuhan layar frontend.
- Timeout dan penanganan kegagalan upstream.

Bukan tanggung jawab gateway:

- Menghitung total harga order.
- Menentukan apakah order boleh berpindah status.
- Mengubah status pembayaran.
- Menentukan eligibility review.
- Menjalankan query langsung ke database domain service.

Contoh route gateway:

```ts
import type { FastifyInstance } from "fastify";

export async function registerOrderProxy(app: FastifyInstance) {
  app.get<{ Params: { id: string } }>("/api/orders/:id", async (request, reply) => {
    const response = await fetch(
      `${process.env.ORDER_SERVICE_URL}/internal/orders/${request.params.id}`,
      {
        headers: {
          authorization: request.headers.authorization ?? "",
          "x-request-id": String(request.id)
        },
        signal: AbortSignal.timeout(3000)
      }
    );

    const body = await response.json();
    return reply.code(response.status).send(body);
  });
}
```

Contoh ini hanya ilustrasi. Implementasi production perlu HTTP client yang terstandar, allowlist header, timeout, tracing, error mapping, dan identity propagation yang tidak mempercayai header dari client publik.

## 7. Pola internal setiap service

Gunakan pemisahan layer di dalam masing-masing service:

| Layer | Tanggung jawab |
|---|---|
| Presentation | HTTP route/controller, validasi transport |
| Application | Use case dan orkestrasi aturan aplikasi |
| Domain | Entity, value object, business rules, domain event |
| Infrastructure | Prisma repository, broker adapter, external API |

Dependency mengarah ke dalam: domain tidak mengimpor Fastify, Prisma, Redis, atau SDK payment gateway.

Contoh application service menggunakan interface repository:

```ts
export interface OrderRepository {
  findById(id: string): Promise<Order | null>;
  save(order: Order): Promise<void>;
}

export class GetOrderUseCase {
  constructor(private readonly orders: OrderRepository) {}

  async execute(id: string): Promise<Order> {
    const order = await this.orders.findById(id);
    if (!order) throw new OrderNotFoundError(id);
    return order;
  }
}
```

Implementasi Prisma berada di infrastructure dan di-inject pada composition root (`app.ts`), bukan di-import langsung oleh domain/use case.

## 8. Database per service dan data ownership

Setiap service mempunyai database/schema dan kredensial database sendiri. Untuk isolasi yang kuat, gunakan database terpisah atau PostgreSQL instance terpisah sesuai kebutuhan operasional.

Contoh logical database:

- `jasakita_auth`
- `jasakita_provider`
- `jasakita_catalog`
- `jasakita_order`
- `jasakita_payment`
- `jasakita_search`
- `jasakita_chat`
- `jasakita_review`
- `jasakita_admin`
- `jasakita_notification`

Untuk tahap awal, database tersebut boleh berada pada satu instance PostgreSQL agar biaya infrastruktur terkendali, tetapi gunakan database/schema dan user/privilege terpisah. Setiap service hanya mendapat credential untuk data miliknya. Ini adalah kompromi operasional, bukan izin untuk berbagi tabel.

Aturan:

1. Service tidak boleh mengakses database service lain.
2. Jangan membuat cross-database join.
3. Gunakan API/event untuk mendapatkan informasi domain lain.
4. Simpan data snapshot bila diperlukan untuk histori transaksi.
5. Migration dijalankan oleh pipeline service pemilik database.
6. Jangan membagikan Prisma model antar-service.
7. Shared contracts tidak boleh berisi Prisma model atau entity internal.

## 9. Komunikasi antar-service

### Synchronous

Gunakan REST/JSON untuk request-response yang membutuhkan hasil langsung, misalnya gateway mengambil detail order dari order-service.

Aturan:
- Internal endpoint tidak diekspos langsung ke internet.
- Terapkan timeout pada setiap network call.
- Retry hanya untuk operasi yang aman/idempotent; gunakan backoff dan batas percobaan.
- Jangan retry tanpa batas.
- Gunakan correlation ID.
- Definisikan error code dan API contract.

### Asynchronous

Gunakan message broker untuk event yang tidak harus diselesaikan dalam request yang sama.

Contoh event:

- `identity.user-registered.v1`
- `provider.profile-approved.v1`
- `catalog.service-updated.v1`
- `order.created.v1`
- `order.accepted.v1`
- `payment.succeeded.v1`
- `payment.failed.v1`
- `order.completed.v1`
- `review.created.v1`

Contoh alur order-payment:

1. `order-service` membuat order berstatus `PENDING_PAYMENT`.
2. `order-service` menyimpan order dan outbox event dalam satu transaksi database.
3. Outbox publisher menerbitkan `order.created.v1`.
4. `payment-service` menerima event dan membuat payment intent secara idempotent.
5. Payment provider mengirim webhook ke `payment-service`.
6. `payment-service` memverifikasi signature, memproses event secara idempotent, lalu menerbitkan `payment.succeeded.v1` atau `payment.failed.v1`.
7. `order-service` mengonsumsi event dan menjalankan validasi transisi status order.
8. `notification-service` mengirim notifikasi berdasarkan event.

Jangan mengandalkan satu transaksi database lintas service. Gunakan Saga/kompensasi untuk alur bisnis multi-service.

### Transactional Outbox

Jika perubahan data harus diikuti publikasi event, simpan perubahan domain dan record outbox dalam transaksi lokal yang sama. Worker menerbitkan outbox yang belum terkirim dan menandainya setelah broker menerima pesan. Consumer harus idempotent karena pesan dapat dikirim ulang.

## 10. Shared contracts

`packages/contracts` hanya berisi kontrak yang memang perlu diketahui lebih dari satu aplikasi:

- HTTP request/response schema publik.
- Event payload schema.
- Enum publik yang merupakan bagian dari kontrak.
- Error code publik.

Contoh:

```ts
import { z } from "zod";

export const paymentSucceededEventSchema = z.object({
  eventId: z.string().uuid(),
  eventType: z.literal("payment.succeeded.v1"),
  occurredAt: z.string().datetime(),
  data: z.object({
    paymentId: z.string().uuid(),
    orderId: z.string().uuid(),
    amount: z.number().int().positive(),
    currency: z.string().length(3)
  })
});

export type PaymentSucceededEvent =
  z.infer<typeof paymentSucceededEventSchema>;
```

Jangan menaruh business logic, Prisma schema, repository, service class, atau entity internal dalam package contracts. Perubahan event/API yang breaking harus memakai versi kontrak baru dan dirilis dengan strategi kompatibilitas.

## 11. Konfigurasi environment

Setiap service memiliki environment schema sendiri dan memvalidasi konfigurasi ketika startup.

Contoh `apps/services/order-service`:

```dotenv
NODE_ENV=development
PORT=4104
DATABASE_URL=postgresql://order_user:local_password@localhost:5432/jasakita_order
REDIS_URL=redis://localhost:6379
MESSAGE_BROKER_URL=amqp://jasakita:local_password@localhost:5672
PAYMENT_SERVICE_URL=http://localhost:4105
```

Contoh gateway:

```dotenv
NODE_ENV=development
PORT=4000
WEB_ORIGIN=http://localhost:3000
AUTH_SERVICE_URL=http://localhost:4101
PROVIDER_SERVICE_URL=http://localhost:4102
CATALOG_SERVICE_URL=http://localhost:4103
ORDER_SERVICE_URL=http://localhost:4104
PAYMENT_SERVICE_URL=http://localhost:4105
```

Simpan `.env.example` per aplikasi/service. Jangan commit `.env` asli. Jangan memakai credential contoh di staging/production. Secret dikelola melalui secret manager atau environment secrets CI/CD.

## 12. Docker Compose dan deployment

Setiap service mempunyai Dockerfile sendiri. Compose lokal menjalankan infrastruktur dan service yang dibutuhkan developer.

Contoh konsep Compose:

```yaml
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: jasakita
      POSTGRES_PASSWORD: local_only_password
      POSTGRES_DB: postgres
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data

  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"

  rabbitmq:
    image: rabbitmq:3-management-alpine
    environment:
      RABBITMQ_DEFAULT_USER: jasakita
      RABBITMQ_DEFAULT_PASS: local_only_password
    ports:
      - "5672:5672"
      - "15672:15672"

  auth-service:
    build:
      context: .
      dockerfile: apps/services/auth-service/Dockerfile
    env_file:
      - apps/services/auth-service/.env
    depends_on:
      - postgres
      - rabbitmq

  order-service:
    build:
      context: .
      dockerfile: apps/services/order-service/Dockerfile
    env_file:
      - apps/services/order-service/.env
    depends_on:
      - postgres
      - rabbitmq

volumes:
  postgres_data:
```

Compose di atas adalah kerangka awal, bukan file production siap pakai. Tambahkan healthcheck, migration job, network internal, user database per service, resource limit, dan service lain sesuai kebutuhan.

Deployment production harus independen per service:
- Build image hanya untuk service yang berubah (atau dependency-nya).
- Tag image dengan commit SHA/version.
- Jalankan migration service terkait secara terkontrol.
- Deploy service dan lakukan readiness check.
- Rollback image jika health check gagal.
- Jaga kompatibilitas event/API selama rolling deployment.

Tidak wajib langsung menggunakan Kubernetes. Mulai dengan container deployment yang dikelola platform pilihan tim; adopsi Kubernetes jika skala dan kebutuhan operasional membenarkannya.

## 13. Reliability, security, dan observability

Minimum sebelum service bertambah banyak:

- Health endpoint: `/health` untuk liveness dan `/ready` untuk readiness.
- Structured logging dengan `requestId`/`correlationId`.
- Metrics dan distributed tracing (OpenTelemetry).
- Timeout untuk semua panggilan jaringan.
- Retry terbatas dengan exponential backoff dan jitter.
- Circuit breaker untuk dependency yang rawan gagal.
- Dead-letter queue dan mekanisme replay untuk event gagal.
- Idempotency key untuk operasi pembayaran dan consumer event.
- Validasi input dan authorization di service pemilik resource.
- TLS untuk komunikasi lintas jaringan production.
- Secret management dan rotasi credential.
- Redaction data sensitif pada log.

Aturan keamanan domain:
- Ownership check tetap dilakukan oleh service pemilik resource.
- Gateway authentication bukan pengganti authorization di service.
- Payment webhook wajib verifikasi signature dan idempotency.
- Jangan percaya nominal atau status pembayaran dari frontend.
- Perubahan status order hanya melalui use case/state machine milik order-service.
- Jangan mencatat password, token, secret, atau data pembayaran sensitif di log.

## 14. Testing strategy

| Test | Fokus | Lokasi |
|---|---|---|
| Unit | Domain rules dan use case | Di masing-masing service |
| Integration | Repository, database, broker adapter | Di masing-masing service |
| Contract | Kompatibilitas API/event producer-consumer | `packages/contracts` dan pipeline service |
| E2E | Alur customer dari pencarian sampai review | `apps/web/tests` atau folder E2E |
| Resilience | Timeout, broker unavailable, duplicate event | Test service terkait |

Prioritaskan:
1. Auth dan permission.
2. Ownership check.
3. Transisi status order.
4. Payment webhook signature dan duplicate delivery.
5. Order-payment saga dan kompensasi.
6. Provider availability conflict.
7. Review hanya setelah order selesai.
8. Consumer event idempotency dan dead-letter handling.

Jalankan test service secara independen. Tambahkan contract test agar perubahan satu service tidak merusak consumer lain.

## 15. CI/CD

Pipeline setiap service minimal:

1. Install dependency menggunakan lockfile.
2. Lint dan typecheck.
3. Unit dan integration test service.
4. Contract test.
5. Build.
6. Build/publish Docker image jika branch/tag sesuai.
7. Deploy hanya service yang berubah.
8. Health/readiness verification.

Perubahan `packages/contracts` dapat memengaruhi beberapa service. Pipeline harus menguji seluruh producer/consumer yang menggunakan kontrak yang berubah.

## 16. Tahapan implementasi yang realistis

Jangan memecah seluruh domain sekaligus. Bangun fondasi microservices dan rilis alur bisnis secara bertahap.

### Tahap 0 — Foundation
- pnpm workspace dan package naming konsisten.
- Gateway dan template domain service.
- PostgreSQL, Redis, broker, MinIO.
- Shared contracts, logging, request ID, health checks.
- CI untuk lint, test, typecheck, build.

### Tahap 1 — Core transaction
- `auth-service`
- `provider-service`
- `catalog-service`
- `order-service`
- `payment-service`
- Integrasi order-payment menggunakan event/outbox.

### Tahap 2 — Customer experience
- `search-service`
- `notification-service`
- `review-service`

### Tahap 3 — Realtime dan operations
- `chat-service`
- `admin-service`
- Observability lanjutan, alerting, deployment automation.

Setiap tahap harus menghasilkan alur end-to-end yang dapat diuji. Jangan membuat service kosong hanya untuk memenuhi diagram.

## 17. Aturan yang tidak boleh dilanggar

1. Jangan mengakses database service lain secara langsung.
2. Jangan import source code internal service lain.
3. Jangan menaruh business logic domain di API Gateway.
4. Jangan mengandalkan transaksi database lintas service.
5. Jangan mengirim event tanpa schema/version yang jelas.
6. Consumer event harus idempotent.
7. Operasi kritikal yang menerbitkan event harus menggunakan outbox atau mekanisme setara.
8. Setiap service memiliki konfigurasi, health check, test, dan Dockerfile sendiri.
9. Authorization resource diperiksa oleh service pemilik resource.
10. Jangan memecah service hanya berdasarkan tabel atau jenis file; batas service harus mengikuti bounded context bisnis.
11. Jangan membuat satu database bersama yang bebas diakses seluruh service.
12. Jangan deploy semua service setiap kali satu service berubah jika tidak diperlukan.

## 18. Keputusan yang perlu dicatat dalam ADR

Sebelum implementasi production, buat ADR untuk:
- Broker final: RabbitMQ atau NATS.
- Strategi database isolation dan credential per service.
- Auth antar-service dan identity propagation.
- Payment provider dan webhook security.
- Saga order-payment dan kompensasi.
- Deployment platform dan strategi rollback.
- Observability, retention log, dan alerting.
- Strategi versioning dan compatibility event.

---

## Catatan akhir

Arsitektur ini membuat JasaKita menjadi **microservices dalam monorepo**: service dipisahkan pada level proses, data ownership, komunikasi, dan deployment. Monorepo tetap digunakan untuk efisiensi kolaborasi dan pengelolaan dependency.

Microservices menambah kompleksitas jaringan, konsistensi data, observability, CI/CD, dan operasi. Karena itu, mulai dari lima service inti pada Tahap 1, lalu tambahkan service lain ketika bounded context dan kebutuhan scaling/ownership sudah jelas. Jangan membuat sembilan atau sepuluh service sekaligus tanpa kebutuhan dan kapasitas operasional yang memadai.
