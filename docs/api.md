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
- Endpoint lain memakai `Authorization: Bearer <access-token>`.
- JWT wajib `alg=HS256`, `typ=JWT`, memiliki `sub`, `role`, `exp` valid.
- Gateway meneruskan token; verifikasi identity dilakukan di setiap service.
- Authorization resource (ownership/admin) dilakukan service pemilik resource.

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
POST  /api/v1/provider/apply
GET   /api/v1/provider/me
PATCH /api/v1/provider/me
PUT   /api/v1/provider/me/availability
GET   /api/v1/provider/:id
PATCH /api/v1/provider/:id/verification        ADMIN
```

### Catalog

```text
GET    /api/v1/catalog/health
GET    /api/v1/catalog/categories
POST   /api/v1/catalog/categories              ADMIN
GET    /api/v1/catalog/services
GET    /api/v1/catalog/services/:id
POST   /api/v1/catalog/services                PROVIDER
PATCH  /api/v1/catalog/services/:id            OWNER/ADMIN
DELETE /api/v1/catalog/services/:id            OWNER/ADMIN
```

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

## Health

```text
GET /health      liveness gateway
GET /ready       readiness (cek database/broker sesuai service)
```
