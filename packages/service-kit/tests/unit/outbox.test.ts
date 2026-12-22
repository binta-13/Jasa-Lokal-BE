import { describe, expect, it, vi } from "vitest";
import { OutboxPublisher, type OutboxStore } from "../../src/outbox";
import type { RabbitBroker } from "../../src/broker";

type Row = {
  id: string;
  eventType: string;
  payload: unknown;
  publishedAt: Date | null;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
};

function makeStore(rows: Row[]): OutboxStore & { rows: Row[] } {
  return {
    rows,
    outboxEvent: {
      async findMany() {
        return rows
          .filter((r) => r.publishedAt === null)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map(({ id, eventType, payload }) => ({ id, eventType, payload }));
      },
      async update({ where, data }: { where: { id: string }; data: Record<string, unknown> }) {
        const row = rows.find((r) => r.id === where.id);
        if (!row) throw new Error("not found");
        if ("publishedAt" in data) row.publishedAt = data.publishedAt as Date | null;
        if ("lastError" in data) row.lastError = (data.lastError as string | null) ?? null;
        const attempts = data.attempts as { increment?: number } | undefined;
        if (attempts?.increment) row.attempts += attempts.increment;
        return row;
      },
    },
  };
}

describe("OutboxPublisher", () => {
  it("marks event published only after broker ack and records metric", async () => {
    const store = makeStore([
      {
        id: "evt-1",
        eventType: "order.created.v1",
        payload: { eventId: "e1" },
        publishedAt: null,
        attempts: 0,
        lastError: "old",
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    ]);
    const publish = vi.fn().mockResolvedValue(undefined);
    const broker = { publish } as unknown as RabbitBroker;
    const metrics = { onPublished: vi.fn(), onPublishFailed: vi.fn() };
    const publisher = new OutboxPublisher(store, broker, 1000, metrics);

    await publisher.publishPending();

    expect(publish).toHaveBeenCalledWith("order.created.v1", { eventId: "e1" });
    expect(store.rows[0].publishedAt).toBeInstanceOf(Date);
    expect(store.rows[0].attempts).toBe(1);
    expect(store.rows[0].lastError).toBeNull();
    expect(metrics.onPublished).toHaveBeenCalledWith("order.created.v1");
    expect(metrics.onPublishFailed).not.toHaveBeenCalled();
  });

  it("records failure and leaves event unpublished when broker publish fails", async () => {
    const store = makeStore([
      {
        id: "evt-2",
        eventType: "payment.succeeded.v1",
        payload: { eventId: "e2" },
        publishedAt: null,
        attempts: 0,
        lastError: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    ]);
    const broker = {
      publish: vi.fn().mockRejectedValue(new Error("broker down")),
    } as unknown as RabbitBroker;
    const metrics = { onPublished: vi.fn(), onPublishFailed: vi.fn() };
    const publisher = new OutboxPublisher(store, broker, 1000, metrics);

    await publisher.publishPending();

    expect(store.rows[0].publishedAt).toBeNull();
    expect(store.rows[0].attempts).toBe(1);
    expect(store.rows[0].lastError).toContain("broker down");
    expect(metrics.onPublished).not.toHaveBeenCalled();
    expect(metrics.onPublishFailed).toHaveBeenCalledWith("payment.succeeded.v1");
  });
});
