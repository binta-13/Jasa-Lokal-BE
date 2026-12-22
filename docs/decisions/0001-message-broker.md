# ADR-0001: RabbitMQ sebagai message broker

- Status: Accepted
- Date: 2026-12-11

## Context

Service domain membutuhkan komunikasi asinkron untuk alur order-payment,
notifikasi, search read model, dan review. Kebutuhan utama: routing berbasis
topic, durable queue, dead-letter queue, dan retry dengan delay.

## Decision

Menggunakan RabbitMQ dengan exchange `jasakita.events` (topic) dan
`jasakita.events.dlx` untuk dead-letter. Setiap consumer memiliki queue sendiri,
queue retry ber-delay, dan queue `.dlq`.

Publish memakai confirm channel. Consumer meng-ack pesan hanya setelah handler
selesai, dan memakai `x-retry-count` untuk backoff terbatas sebelum DLQ.

## Consequences

- Event dapat di-replay dari DLQ secara manual.
- Outbox publisher aman terhadap kehilangan event karena menunggu broker ack.
- Duplikasi tetap mungkin terjadi; consumer wajib idempotent.
- Tim harus mengoperasikan RabbitMQ (monitoring queue depth, DLQ, disk).

## Alternatives rejected

- NATS: ringan, tetapi tooling DLQ/management dan tim familiarity kalah.
- Kafka: throughput tinggi, tetapi operasional berlebihan untuk skala awal.
