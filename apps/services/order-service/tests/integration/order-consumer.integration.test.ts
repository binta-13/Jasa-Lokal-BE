import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../../src/generated/client";
import { PrismaOrderRepository } from "../../src/modules/orders/infrastructure/prisma-order.repository";
import { Order } from "../../src/modules/orders/domain/order.entity";
import { RabbitBroker } from "@jasakita/service-kit";
import {
  registerPaymentResultConsumer,
  registerReviewConsumer,
} from "../../src/modules/orders/infrastructure/order-event.consumer";

const brokerUrl = process.env.MESSAGE_BROKER_URL ?? "amqp://jasakita:jasakita@localhost:5672";
const dbUrl =
  process.env.ORDER_DATABASE_URL ??
  "postgresql://jasakita_order:order_local_password@localhost:5432/jasakita_order";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor<T>(fn: () => Promise<T | null>, timeoutMs = 10_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      const v = await fn();
      if (v !== null) return v;
    } catch {
      // retry
    }
    if (Date.now() - start > timeoutMs) throw new Error("timeout waiting for condition");
    await wait(200);
  }
}

const logger = { info: () => undefined, error: () => undefined, warn: () => undefined } as any;

describe("order consumers (real broker + db)", () => {
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  const repo = new PrismaOrderRepository(prisma);
  const broker = new RabbitBroker(brokerUrl);

  beforeAll(async () => {
    await prisma.$connect();
    await broker.connectWithRetry(15);
    await registerPaymentResultConsumer(broker, repo, logger);
    await registerReviewConsumer(broker, repo, logger);
  });

  afterAll(async () => {
    await broker.close();
    await prisma.$disconnect();
  });

  it("consumes payment.succeeded.v1 once (idempotent by eventId)", async () => {
    const order = Order.create({
      customerId: randomUUID(),
      providerId: randomUUID(),
      serviceId: randomUUID(),
      scheduledAt: new Date("2026-12-05T09:00:00.000Z"),
      address: "Jl. Consumer Test 1",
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
      },
      [],
    );

    const event = {
      eventId: randomUUID(),
      eventType: "payment.succeeded.v1",
      version: 1,
      producer: "payment-service",
      occurredAt: new Date().toISOString(),
      data: {
        paymentId: randomUUID(),
        orderId: order.id,
        amount: 150000,
        currency: "IDR",
        paidAt: new Date().toISOString(),
      },
    };

    await broker.publish("payment.succeeded.v1", event);
    await broker.publish("payment.succeeded.v1", event); // duplicate delivery

    const stored = await waitFor(async () => {
      const row = await prisma.order.findUnique({ where: { id: order.id } });
      return row?.status === "PAID" ? row : null;
    });

    expect(stored.status).toBe("PAID");
    // give duplicate time to be processed
    await wait(500);
    const processed = await prisma.processedEvent.findMany({ where: { eventId: event.eventId } });
    expect(processed).toHaveLength(1);
    const outbox = await prisma.outboxEvent.findMany({
      where: { aggregateId: order.id, eventType: "order.status-changed.v1" },
    });
    expect(outbox.length).toBe(1);
  });

  it("consumes review.created.v1 once and marks order REVIEWED", async () => {
    const order = Order.create({
      customerId: randomUUID(),
      providerId: randomUUID(),
      serviceId: randomUUID(),
      scheduledAt: new Date("2026-12-05T09:00:00.000Z"),
      address: "Jl. Consumer Test 2",
      serviceTitleSnapshot: "Servis",
      providerNameSnapshot: "Ani",
      totalPrice: 100000,
      currency: "IDR",
    });
    // create as COMPLETED so review transition is valid
    await prisma.order.create({
      data: {
        id: order.id,
        customerId: order.customerId,
        providerId: order.providerId,
        serviceId: order.serviceId,
        scheduledAt: order.scheduledAt,
        address: order.address,
        serviceTitleSnapshot: order.serviceTitleSnapshot,
        providerNameSnapshot: order.providerNameSnapshot,
        totalPrice: order.totalPrice,
        currency: order.currency,
        status: "COMPLETED",
      },
    });

    const event = {
      eventId: randomUUID(),
      eventType: "review.created.v1",
      version: 1,
      producer: "review-service",
      occurredAt: new Date().toISOString(),
      data: {
        reviewId: randomUUID(),
        orderId: order.id,
        providerId: order.providerId,
        customerId: order.customerId,
        rating: 5,
        comment: "Mantap",
        createdAt: new Date().toISOString(),
      },
    };

    await broker.publish("review.created.v1", event);
    await broker.publish("review.created.v1", event);

    const stored = await waitFor(async () => {
      const row = await prisma.order.findUnique({ where: { id: order.id } });
      return row?.status === "REVIEWED" ? row : null;
    });
    expect(stored.status).toBe("REVIEWED");
    await wait(500);
    const processed = await prisma.processedEvent.findMany({ where: { eventId: event.eventId } });
    expect(processed).toHaveLength(1);
  });
});
