# ADR-0007: Observability, retensi log, dan alerting

- Status: Proposed
- Date: 2026-12-11

## Context

Implementasi saat ini sudah memiliki structured logging dan `requestId`, tetapi
belum memiliki metrics, distributed tracing, dan alerting terpusat.

## Decision (proposed)

- Structured JSON log dengan `requestId`/`correlationId`; redaksi header
  authorization, cookie, dan data sensitif.
- OpenTelemetry untuk trace HTTP dan publish/consume event, diekspor ke
  collector.
- Metrics minimum: request latency/error rate, outbox backlog, consumer lag,
  DLQ depth, koneksi database, dan broker.
- Retensi log 30 hari untuk staging dan 90 hari untuk production (disesuaikan
  kebijakan data).
- Alert: error rate > 5% selama 5 menit, outbox backlog > 100 selama 10 menit,
  DLQ > 0, database tidak reachable.

## Consequences

- Perlu collector/backend observability dan biaya penyimpanan.
- Perlu instrumentasi di shared `service-kit` agar konsisten.
- Sampai diadopsi, incident response mengandalkan log container dan RabbitMQ
  management.

## Alternatives rejected

- Logging tanpa korelasi: sulit menelusuri alur lintas service.
- Metrics per service tanpa standar: dashboard tidak konsisten.
