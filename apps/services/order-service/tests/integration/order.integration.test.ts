import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../../src/generated/client";
import { PrismaOrderRepository } from "../../src/modules/orders/infrastructure/prisma-order.repository";
import { Order } from "../../src/modules/orders/domain/order.entity";

const dbUrl =
  process.env.ORDER_DATABASE_URL ??
  "postgresql://jasakita_order:order_local_password@localhost:5432/jasakita_order";

describe("order integration (db)", () => {
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  const repo = new PrismaOrderRepository(prisma);

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("applies payment result once (idempotent by eventId) and emits outbox on first processing", async () => {
    const order = Order.create({
      customerId: randomUUID(),
      providerId: randomUUID(),
      serviceId: randomUUID(),
      scheduledAt: new Date("2026-12-05T09:00:00.000Z"),
      address: "Jl. Contoh No. 1",
      serviceTitleSnapshot: "Cuci AC",
      providerNameSnapshot: "Budi",
      totalPrice: 150000,
      currency: "IDR",
    });
    await repo.create(
      order,
      {
        actorId: order.customerId,
        action: "CREATE_ORDER",
        fromValue: null,
        toValue: "PENDING_PAYMENT",
        metadata: { source: "test" },
      },
      [
        {
          eventType: "order.created.v1",
          payload: { eventId: randomUUID(), eventType: "order.created.v1", data: {} },
        },
      ],
    );

    const eventId = randomUUID();
    const input = {
      eventId,
      eventType: "payment.succeeded.v1",
      orderId: order.id,
      action: "PAID" as const,
      actorId: null,
    };

    const first = await repo.applyPaymentResult(input);
    const second = await repo.applyPaymentResult(input);

    expect(first).toBe("processed");
    expect(second).toBe("ignored");

    const stored = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(stored.status).toBe("PAID");

    const processed = await prisma.processedEvent.findMany({ where: { eventId } });
    expect(processed).toHaveLength(1);

    const outbox = await prisma.outboxEvent.findMany({
      where: { aggregateId: order.id, eventType: "order.status-changed.v1" },
    });
    // applyPaymentResult writes status-changed once
    expect(outbox.length).toBe(1);
  });

  it("does not regress status on duplicate/stale payment event", async () => {
    const order = Order.create({
      customerId: randomUUID(),
      providerId: randomUUID(),
      serviceId: randomUUID(),
      scheduledAt: new Date("2026-12-05T09:00:00.000Z"),
      address: "Jl. Contoh No. 2",
      serviceTitleSnapshot: "Servis",
      providerNameSnapshot: "Ani",
      totalPrice: 100000,
      currency: "IDR",
    });
    await repo.create(
      order,
      {
        actorId: order.customerId,
        action: "CREATE_ORDER",
        fromValue: null,
        toValue: "PENDING_PAYMENT",
        metadata: { source: "test" },
      },
      [],
    );

    await repo.applyPaymentResult({
      eventId: randomUUID(),
      eventType: "payment.succeeded.v1",
      orderId: order.id,
      action: "PAID",
      actorId: null,
    });
    // stale/duplicate-different-event failed arrives later
    const result = await repo.applyPaymentResult({
      eventId: randomUUID(),
      eventType: "payment.failed.v1",
      orderId: order.id,
      action: "PAYMENT_FAILED",
      actorId: null,
    });

    expect(result).toBe("ignored");
    const stored = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(stored.status).toBe("PAID");
  });
});
