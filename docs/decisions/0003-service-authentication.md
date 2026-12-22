# ADR-0003: Autentikasi antar-service dan propagasi identity

- Status: Accepted
- Date: 2026-12-11

## Context

Gateway menerima request pengguna dan meneruskan ke service domain. Service
harus dapat memverifikasi identity dan tetap melakukan authorization atas
resource yang dimilikinya.

## Decision

- Auth-service menerbitkan JWT HS256 berisi `sub`, `role`, `exp` (dan `iat`).
- Verifikasi token dilakukan di setiap service dengan `JWT_SECRET` yang sama,
  melalui `createAuthGuard` dari `@jasakita/service-kit`.
- Verifikasi menolak `alg` selain `HS256`, `typ` selain `JWT`, claim tidak
  valid, token kedaluwarsa, dan `iat` yang terlalu jauh di masa depan.
- Gateway hanya meneruskan `Authorization` dan `x-request-id`. Gateway bukan
  pengganti authorization di service.
- Authorization resource (ownership, admin) diperiksa service pemilik data.

## Consequences

- Rotasi `JWT_SECRET` harus dikoordinasikan dengan semua service.
- Untuk production dengan banyak service, pertimbangkan asymmetric key atau
  identity provider terpusat.
- Identity tidak boleh dipercaya dari body/header selain token yang tervalidasi.

## Alternatives rejected

- Gateway melakukan semua authorization: melanggar aturan service pemilik
  resource dan membuat gateway berisi business logic.
- Session check ke auth-service di setiap request: menambah latency dan titik
  gagal tanpa manfaat untuk token berumur pendek.
