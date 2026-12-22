# ADR-0008: Versioning dan kompatibilitas event

- Status: Accepted
- Date: 2026-12-11

## Context

Producer dan consumer di-deploy independen. Perubahan schema event tidak boleh
mematikan consumer yang masih berjalan.

## Decision

- Nama event memakai suffix versi, contoh `order.created.v1`.
- Envelope wajib berisi `eventId`, `eventType`, `version`, `producer`,
  `occurredAt`, dan `data`.
- Schema Zod untuk setiap event berada di `packages/contracts` dan menjadi
  kontrak bersama.
- Perubahan additive (field opsional baru) tetap di versi yang sama.
- Perubahan breaking membuat event `.v2`; producer dapat mengirim keduanya
  selama masa transisi, consumer lama tetap berjalan.
- Consumer harus mengabaikan field yang tidak dikenal dan memvalidasi payload
  sebelum diproses.
- Event ID dipakai untuk idempotensi.

## Consequences

- Menambah versi berarti memelihara producer/consumer ganda sementara.
- Kontrak harus di-review seperti API publik.
- Test contract dijalankan saat `packages/contracts` berubah.

## Alternatives rejected

- Satu schema tanpa versi: perubahan breaking langsung memutus consumer.
- Schema registry pihak ketiga: belum diperlukan untuk skala saat ini.
