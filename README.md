# JasaKita API

Backend JasaKita sebagai **microservice-first modular monolith** untuk fase MVP.

## Tujuan

- Satu entrypoint untuk frontend lewat API Gateway.
- Setiap domain bisnis berjalan sebagai service terpisah.
- Setiap service memiliki database sendiri.
- Integrasi lintas service bersifat asynchronous melalui message broker.

## Arsitektur

- Gateway: pps/api-gateway
- Services:
  - pps/services/auth-service
  - pps/services/provider-service
  - pps/services/catalog-service
  - pps/services/order-service
  - pps/services/payment-service
  - pps/services/search-service
  - pps/services/notification-service
  - pps/services/review-service
- Shared packages:
  - packages/contracts
  - packages/service-kit
  - packages/observability

Detail arsitektur: [docs/architecture.md](./docs/architecture.md)

## Menjalankan lokal

1. Salin environment:

`powershell
Copy-Item .env.example .env
`

2. Install dependency:

`powershell
pnpm install
`

3. Jalankan stack:

`powershell
docker compose up --build
`

Gateway default: http://localhost:4000

## Endpoint publik

- GET /health
- GET /ready
- GET /metrics
- POST /api/v1/auth/register (sets httpOnly auth cookies)
- POST /api/v1/auth/login (sets httpOnly auth cookies)
- POST /api/v1/auth/refresh (rotates httpOnly auth cookies)
- POST /api/v1/auth/logout (clears auth cookies)
- GET /api/v1/auth/me
- POST /api/v1/provider/apply
- GET /api/v1/catalog/categories
- POST /api/v1/order/
- GET /api/v1/search/services

## Catatan penting

- Request dari frontend selalu ke gateway, bukan langsung ke service.
- Database per service tidak boleh diakses silang.
- Event contract wajib backward compatible; perubahan breaking harus versi baru (*.v2).
- JWT secret dan credential database hanya untuk local development; production wajib pakai secret manager.
- Auth browser memakai httpOnly cookie (jk_access_token, jk_refresh_token) dan CORS origin eksplisit; refresh token di-rotasi dan reuse dicabut.

Dokumen tambahan:

- [docs/api.md](./docs/api.md)
- [docs/kekurangan-be.md](./docs/kekurangan-be.md)
- [docs/runbooks/local-development.md](./docs/runbooks/local-development.md)
- [docs/runbooks/migrations.md](./docs/runbooks/migrations.md)
- [docs/runbooks/dead-letter-replay.md](./docs/runbooks/dead-letter-replay.md)
- [docs/decisions/README.md](./docs/decisions/README.md)
