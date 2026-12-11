# Runbook: Dead-Letter Queue dan Replay

## Kapan pesan masuk DLQ

Consumer gagal memproses pesan setelah beberapa retry (exponential backoff).
Setelah `maxRetries` tercapai, adapter melakukan `nack(requeue=false)` sehingga
pesan masuk ke `<queue>.dlq`.

## Investigasi

1. Cek RabbitMQ management (`http://127.0.0.1:15672`).
2. Lihat queue `<service>.<event>.dlq` dan jumlah pesan.
3. Baca payload dan header `x-retry-count`.
4. Cari log service terkait berdasarkan `eventId`/`requestId`.

Penyebab umum:

- Payload tidak sesuai schema setelah perubahan kontrak.
- Bug handler atau dependency database/HTTP down.
- Consumer belum di-deploy untuk event versi baru.
- Race condition idempotensi.

## Replay

Setelah penyebab diperbaiki:

1. Pastikan consumer versi baru sudah healthy.
2. Pindahkan pesan dari DLQ ke exchange asal dengan routing key event, atau
   gunakan shovel/management UI.
3. Pantau queue utama dan DLQ; pastikan tidak terjadi loop.
4. Karena consumer idempotent, replay aman dilakukan.

Contoh (RabbitMQ management UI): buka queue `.dlq` -> *Get messages* -> publish
ulang ke exchange `jasakita.events` dengan routing key = `eventType`.

## Pencegahan

- Validasi schema di consumer sebelum efek samping.
- Alert saat DLQ > 0.
- Uji perubahan kontrak dengan contract test.
- Pastikan handler aman terhadap duplicate delivery.

## Catatan

Replay tool otomatis belum tersedia; saat ini dilakukan manual melalui RabbitMQ
management. Tool ini tercatat sebagai backlog observability/operations.
