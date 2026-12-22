# ADR-0004: Keamanan webhook pembayaran

- Status: Accepted
- Date: 2026-12-11

## Context

Webhook pembayaran berasal dari pihak eksternal dan menentukan status uang.
Webhook dapat dipalsukan, dikirim ulang, atau tiba tidak berurutan.

## Decision

- Signature wajib: `x-payment-signature = HMAC-SHA256(rawBody, secret)`.
- Gateway mempertahankan raw body agar signature dihitung atas byte yang sama.
- payment-service memverifikasi signature dengan perbandingan timing-safe.
- Setiap webhook dicatat di ledger dengan event ID unik; pengiriman ulang
  diabaikan secara idempotent.
- Nominal dan status tidak pernah dipercaya dari frontend.
- Transisi status payment memakai optimistic concurrency.
- Event hasil (`payment.succeeded.v1` / `payment.failed.v1`) ditulis melalui
  outbox dalam transaksi yang sama.
- Secret disediakan lewat environment/secret manager, bukan repository.

## Consequences

- Gateway harus meneruskan body mentah, bukan hasil re-serialisasi JSON.
- Perubahan format payload provider memerlukan adaptasi verifikasi.
- Webhook yang signature-nya gagal tidak boleh mengubah state apa pun.

## Alternatives rejected

- Verifikasi di gateway: gateway akan mengetahui detail payment dan berisi
  business logic.
- Tanpa idempotency: retry provider dapat menggandakan pembayaran/event.
