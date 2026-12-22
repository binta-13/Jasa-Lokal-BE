# ADR-0002: Isolasi database dan credential per service

- Status: Accepted
- Date: 2026-12-11

## Context

Satu instance PostgreSQL lebih murah untuk tahap awal, tetapi shared database
dan shared credential melanggar data ownership serta membuat perubahan schema
saling mengunci.

## Decision

Satu logical database per service pada instance PostgreSQL yang sama untuk
tahap awal. Setiap service memiliki role sendiri yang hanya dapat `CONNECT` ke
database-nya dan menjadi owner database tersebut. Service lain tidak memiliki
credential untuk database itu.

Migration dijalankan job `migrations` yang terkontrol, bukan di setiap replica
saat boot. Di production credential diberikan melalui secret manager.

## Consequences

- Tidak ada cross-database join atau akses tabel service lain.
- Untuk informasi domain lain, service memakai API atau event dan menyimpan
  snapshot bila perlu.
- Pemisahan ke instance fisik dapat dilakukan per service tanpa mengubah model
  data.
- Operasional bertambah: rotasi credential dan provisioning role per service.

## Alternatives rejected

- Shared database + shared user: melanggar aturan ownership dan sulit diaudit.
- Database terpisah per instance sejak awal: biaya operasional terlalu tinggi
  untuk tahap awal.
