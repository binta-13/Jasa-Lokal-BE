# API Contract

Semua endpoint publik diakses melalui API Gateway pada `http://localhost:4000`.
Service domain tidak diekspos langsung ke host.

## Konvensi response

Sukses:

```json
{
  "data": {},
  "error": null,
  "meta": { "requestId": "..." }
}
```

Error:

```json
{
  "data": null,
  "error": { "code": "VALIDATION_ERROR", "message": "..." },
  "meta": { "requestId": "..." }
}
```

Kode error umum didefinisikan di
`packages/contracts/src/schemas/common.ts`.

## Autentikasi

- `POST /api/v1/auth/register`, `/login`, `/refresh`, `/logout` bersifat publik.
- Endpoint terproteksi menerima `Authorization: Bearer <access-token>` **atau**
  cookie akses httpOnly (`jk_access_token`) yang diset auth-service saat
  login/register/refresh.
- Refresh token dikirim sebagai cookie httpOnly (`jk_refresh_token`, path auth)
  atau body `refreshToken` pada `POST /api/v1/auth/refresh`; `/logout` membersihkan
  cookie.
- JWT wajib `alg=HS256`, `typ=JWT`, memiliki `sub`, `role`, `exp` valid.
- Gateway meneruskan header/cookie; verifikasi identity dilakukan di setiap service.
- Authorization resource (ownership/admin) dilakukan service pemilik resource.
- Parameter path/query ID yang tidak valid (bukan UUID) dikembalikan sebagai
  `400 VALIDATION_ERROR` (kecuali `GET /api/v1/provider/:id` yang menyembunyikannya
  sebagai `404`).

## Endpoint

### Auth

```text
GET   /api/v1/auth/health
POST  /api/v1/auth/register
POST  /api/v1/auth/login
POST  /api/v1/auth/refresh
POST  /api/v1/auth/logout
GET   /api/v1/auth/me
```

### Provider

```text
GET   /api/v1/provider/health
GET   /api/v1/provider/                (public, list provider VERIFIED; filter: city,q,category,categoryId,sort,page,limit)
GET   /api/v1/provider/categories       (public, kategori yang dipakai provider VERIFIED)
POST  /api/v1/provider/apply
GET   /api/v1/provider/me
PATCH /api/v1/provider/me
PUT   /api/v1/provider/me/categories    (set kategori provider milik sendiri)
PUT   /api/v1/provider/me/availability
GET   /api/v1/provider/:id              (public, hanya VERIFIED)
PATCH /api/v1/provider/:id/verification ADMIN
```

`PATCH /api/v1/provider/me` menerbitkan event pembaruan profil (dipakai search
read model).

### Catalog

```text
GET    /api/v1/catalog/health
GET    /api/v1/catalog/categories
POST   /api/v1/catalog/categories              ADMIN
GET    /api/v1/catalog/services       (public, hanya aktif; filter: providerId,categoryId,q)
GET    /api/v1/catalog/services/mine  PROVIDER (?includeInactive=true)
GET    /api/v1/catalog/services/:id   (public, hanya aktif)
POST   /api/v1/catalog/services       PROVIDER VERIFIED
PATCH  /api/v1/catalog/services/:id   OWNER/ADMIN
DELETE /api/v1/catalog/services/:id   OWNER/ADMIN
```

Catatan: pembuatan layanan ditolak bila profil provider belum `VERIFIED`.
`categoryId`/ID tidak valid menghasilkan `400`.

### Order

```text
GET  /api/v1/order/health
POST /api/v1/order/orders
GET  /api/v1/order/orders
GET  /api/v1/order/orders/:id
POST /api/v1/order/orders/:id/transitions
```

Transisi status hanya melalui state machine order-service:

```text
PENDING_PAYMENT -> PAID -> ACCEPTED -> IN_PROGRESS -> COMPLETED -> REVIEWED
                \-> CANCELLED / EXPIRED / REJECTED
```

### Payment

```text
GET  /api/v1/payment/health
GET  /api/v1/payment/payments/:id
GET  /api/v1/payment/payments/order/:orderId
POST /api/v1/payment/webhooks/payment
```

Webhook wajib menyertakan header:

```text
x-payment-signature: HMAC-SHA256(rawBody, PAYMENT_WEBHOOK_SECRET)
```

Gateway mempertahankan raw body agar signature dapat diverifikasi. Webhook
idempotent: pengiriman ulang dengan event ID sama tidak mengubah state dua kali.

### Search

```text
GET /api/v1/search/search/services
GET /api/v1/search/search/providers
```

### Notification

```text
GET   /api/v1/notification/notifications
GET   /api/v1/notification/notifications/unread-count
PATCH /api/v1/notification/notifications/:id/read
```

### Review

```text
POST /api/v1/review/reviews
GET  /api/v1/review/reviews/:id
GET  /api/v1/review/reviews/order/:orderId
GET  /api/v1/review/reviews/provider/:providerId
```

Review hanya diterima jika order sudah `COMPLETED` dan milik user yang sama.

## Health & metrics

```text
GET /health                           liveness gateway
GET /ready                            readiness gateway (agregasi /ready upstream)
GET /metrics                          Prometheus metrics gateway
GET /api/v1/<service>/metrics         Prometheus metrics service (proxied)
```

Kedua path metrics dilindungi `METRICS_TOKEN`: butuh `Authorization: Bearer <token>`
atau `x-metrics-token`. Jika `METRICS_TOKEN` tidak dikonfigurasi, keduanya
disembunyikan (404).
