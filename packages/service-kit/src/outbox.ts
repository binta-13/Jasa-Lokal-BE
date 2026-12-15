import type { RabbitBroker } from "./broker";

export type OutboxEventRecord = {
  id: string;
  eventType: string;
  payload: unknown;
};

/**
 * Minimal structural interface implemented by every service's generated
 * PrismaClient. Keeping it generic means the outbox worker does not depend on
 * another service's Prisma models.
 */
export type OutboxStore = {
  outboxEvent: {
    findMany(args: {
      where: { publishedAt: null };
      orderBy: { createdAt: "asc" };
      take: number;
    }): Promise<OutboxEventRecord[]>;
    update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
  };
};

export type OutboxMetrics = {
  onPublished(eventType: string): void;
  onPublishFailed(eventType: string): void;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 1000) : "unknown error";
}

/**
 * Polls unpublished outbox rows and publishes them. A row is only marked as
 * published after the broker confirm channel acknowledges it, so a crash
 * between write and ack results in a duplicate publish (consumers are
 * idempotent) rather than a silently lost event.
 */
export class OutboxPublisher {
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly store: OutboxStore,
    private readonly broker: RabbitBroker,
    private readonly intervalMs: number,
    private readonly metrics?: OutboxMetrics,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.publishPending(), this.intervalMs);
    this.timer.unref();
    void this.publishPending();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  async publishPending(limit = 20): Promise<void> {
    if (this.running) return;
    this.running = true;

    try {
      const events = await this.store.outboxEvent.findMany({
        where: { publishedAt: null },
        orderBy: { createdAt: "asc" },
        take: limit,
      });

      for (const event of events) {
        try {
          await this.broker.publish(event.eventType, event.payload);
          await this.store.outboxEvent.update({
            where: { id: event.id },
            data: {
              publishedAt: new Date(),
              attempts: { increment: 1 },
              lastError: null,
            },
          });
          this.metrics?.onPublished(event.eventType);
        } catch (error) {
          await this.store.outboxEvent.update({
            where: { id: event.id },
            data: {
              attempts: { increment: 1 },
              lastError: errorMessage(error),
            },
          });
          this.metrics?.onPublishFailed(event.eventType);
        }
      }
    } finally {
      this.running = false;
    }
  }
}
