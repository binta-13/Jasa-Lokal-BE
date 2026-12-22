# Architecture Decision Records

Setiap keputusan arsitektur yang memengaruhi lebih dari satu service dicatat di
folder ini. Format: konteks, keputusan, konsekuensi, dan alternatif yang
ditolak.

| ADR | Judul | Status |
|---|---|---|
| [0001](./0001-message-broker.md) | RabbitMQ sebagai message broker | Accepted |
| [0002](./0002-database-isolation.md) | Isolasi database dan credential per service | Accepted |
| [0003](./0003-service-authentication.md) | Autentikasi antar-service dan propagasi identity | Accepted |
| [0004](./0004-payment-webhook-security.md) | Keamanan webhook pembayaran | Accepted |
| [0005](./0005-outbox-and-saga.md) | Transactional outbox dan saga order-payment | Accepted |
| [0006](./0006-deployment-and-rollback.md) | Deployment dan rollback per service | Accepted |
| [0007](./0007-observability.md) | Observability, retensi log, dan alerting | Proposed |
| [0008](./0008-event-versioning.md) | Versioning dan kompatibilitas event | Accepted |

ADR baru dibuat sebelum perubahan production yang bersifat lintas service.
