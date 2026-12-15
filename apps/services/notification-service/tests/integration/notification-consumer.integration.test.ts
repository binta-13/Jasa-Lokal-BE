import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../../src/generated/client";
import { PrismaNotificationRepository } from "../../src/modules/notifications/infrastructure/prisma-notification.repository";
import { CreateNotificationFromEventUseCase } from "../../src/modules/notifications/application/notification.usecases";
import { registerNotificationConsumers } from "../../src/modules/notifications/infrastructure/notification.consumer";
import { RabbitBroker } from "@jasakita/service-kit";
import { env } from "../../src/env";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor<T>(fn: () => Promise<T | null>, timeoutMs = 10_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      const v = await fn();
      if (v !== null) return v;
    } catch {
      /* retry */
    }
    if (Date.now() - start > timeoutMs) throw new Error("timeout waiting for condition");
    await wait(200);
  }
}
const logger = {
  info: () => undefined,
  error: () => undefined,
  warn: () => undefined,
} as unknown as import("fastify").FastifyBaseLogger;

describe("notification consumer (real broker + db)", () => {
  const prisma = new PrismaClient({ datasources: { db: { url: env.NOTIFICATION_DATABASE_URL } } });
  const repo = new PrismaNotificationRepository(prisma);
  const broker = new RabbitBroker(env.MESSAGE_BROKER_URL);

  beforeAll(async () => {
    await prisma.$connect();
    await broker.connectWithRetry(15);
    await registerNotificationConsumers(
      broker,
      new CreateNotificationFromEventUseCase(repo),
      logger,
    );
  });
  afterAll(async () => {
    await broker.close();
    await prisma.$disconnect();
  });

  it("creates notification once for duplicate order.created.v1 deliveries", async () => {
    const userId = randomUUID();
    const event = {
      eventId: randomUUID(),
      eventType: "order.created.v1",
      version: 1,
      producer: "order-service",
      occurredAt: new Date().toISOString(),
      data: {
        orderId: randomUUID(),
        customerId: userId,
        providerId: randomUUID(),
        serviceId: randomUUID(),
        serviceTitle: "Cuci AC",
        totalPrice: 150000,
        currency: "IDR",
        scheduledAt: "2026-12-05T09:00:00.000Z",
        address: "Jl. Contoh",
        createdAt: new Date().toISOString(),
      },
    };

    await broker.publish(event.eventType, event);
    await broker.publish(event.eventType, event);

    const row = await waitFor(async () =>
      prisma.notification.findUnique({ where: { eventId: event.eventId } }),
    );
    expect(row.userId).toBe(userId);
    expect(row.type).toBe("ORDER_CREATED");

    await wait(500);
    const rows = await prisma.notification.findMany({ where: { eventId: event.eventId } });
    expect(rows).toHaveLength(1);
  });

  it("creates notification once for duplicate review.created.v1 deliveries", async () => {
    const userId = randomUUID();
    const event = {
      eventId: randomUUID(),
      eventType: "review.created.v1",
      version: 1,
      producer: "review-service",
      occurredAt: new Date().toISOString(),
      data: {
        reviewId: randomUUID(),
        orderId: randomUUID(),
        providerId: randomUUID(),
        customerId: userId,
        rating: 5,
        comment: "Ok",
        createdAt: new Date().toISOString(),
      },
    };

    await broker.publish(event.eventType, event);
    await broker.publish(event.eventType, event);

    const row = await waitFor(async () =>
      prisma.notification.findUnique({ where: { eventId: event.eventId } }),
    );
    expect(row.userId).toBe(userId);
    await wait(500);
    expect((await prisma.notification.findMany({ where: { eventId: event.eventId } })).length).toBe(
      1,
    );
  });
});
