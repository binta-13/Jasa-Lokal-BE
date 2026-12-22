# ADR-0006: Deployment dan rollback per service

- Status: Accepted
- Date: 2026-12-11

## Context

Monorepo tidak berarti satu unit deploy. Satu perubahan service tidak boleh
memaksa deploy ulang semua service.

## Decision

- Satu Docker image per service, dibangun dari build context root agar
  dependency `workspace:*` dapat di-resolve.
- Image diberi tag commit SHA/version.
- Migration dijalankan job `migrations` sebelum rollout service, bukan di
  command start aplikasi.
- Rollout dilakukan per service dengan readiness check `/ready`.
- Rollback dilakukan dengan mengembalikan image sebelumnya; migration harus
  backward compatible (expand/contract).
- Compose lokal memakai network terpisah: hanya gateway yang mem-publish port.

## Consequences

- Pipeline perlu matrix build dan hanya men-deploy service yang berubah.
- Perubahan `packages/contracts` memengaruhi banyak service dan harus diuji
  seluruh producer/consumer terkait.
- Migration yang tidak kompatibel mundur memblokir rollback.

## Alternatives rejected

- Deploy seluruh monorepo setiap perubahan: lambat dan menambah risiko.
- Migration otomatis di setiap replica: race condition dan rollout tidak
  terkontrol.
