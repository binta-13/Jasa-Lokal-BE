# ADR-0005: Transactional outbox dan saga order-payment

- Status: Accepted
- Date: 2026-12-11

## Context

Perubahan status order dan publikasi event tidak boleh berbeda hasil. Tidak ada
transaksi database lintas service.

## Decision

- Perubahan domain dan record `outboxEvent` ditulis dalam satu transaksi lokal.
- Worker mem-poll outbox, publish ke RabbitMQ melalui confirm channel, lalu
  menandai `publishedAt` hanya setelah broker ack.
- Kegagalan publish menaikkan `attempts` dan menyimpan `lastError`; baris tetap
  tersedia untuk percobaan berikutnya.
- Consumer menyimpan event ID yang sudah diproses dalam transaksi yang sama
  dengan perubahan domain, sehingga redelivery tidak menggandakan efek.
- Alur order-payment memakai saga berbasis event: order membuat payment intent,
  payment mengirim hasil, order melakukan transisi. Kompensasi dilakukan lewat
  event (`payment.failed.v1` -> order `CANCELLED`).
- Duplikasi publish lebih dipilih daripada kehilangan event.

## Consequences

- Eventual consistency: UI harus siap status order/payment tertunda sesaat.
- Butuh monitoring backlog outbox (`publishedAt IS NULL`) dan DLQ.
- Consumer baru wajib idempotent dan menangani event lama/berurutan.

## Alternatives rejected

- Dual write (DB lalu publish langsung): dapat kehilangan event saat crash.
- Distributed transaction/2PC: tidak didukung dan terlalu rapuh.
