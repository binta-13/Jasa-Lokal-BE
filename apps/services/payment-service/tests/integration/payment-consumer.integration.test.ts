import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../../src/generated/client";
import { PrismaPaymentRepository } from "../../src/modules/payments/infrastructure/prisma-payment.repository";
import { CreatePaymentFromOrderUseCase } from "../../src/modules/payments/application/create-payment-from-order.usecase";
import { registerOrderCreatedConsumer } from "../../src/modules/payments/infrastructure/order-created.consumer";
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
      // retry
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

describe("payment order-created consumer (real broker + db)", () => {
  const prisma = new PrismaClient({ datasources: { db: { url: env.PAYMENT_DATABASE_URL } } });
  const repo = new PrismaPaymentRepository(prisma);
  const broker = new RabbitBroker(env.MESSAGE_BROKER_URL);

  beforeAll(async () => {
    await prisma.$connect();
    await broker.connectWithRetry(15);
    await registerOrderCreatedConsumer(
      broker,
      new CreatePaymentFromOrderUseCase(repo, "mock"),
      logger,
    );
  });

  afterAll(async () => {
    await broker.close();
    await prisma.$disconnect();
  });

  it("creates payment once for duplicate order.created.v1 deliveries", async () => {
    const orderId = randomUUID();
    const event = {
      eventId: randomUUID(),
      eventType: "order.created.v1",
      version: 1,
      producer: "order-service",
      occurredAt: new Date().toISOString(),
      data: {
        orderId,
        customerId: randomUUID(),
        providerId: randomUUID(),
        serviceId: randomUUID(),
        serviceTitle: "Cuci AC",
        totalPrice: 150000,
        currency: "IDR",
        scheduledAt: "2026-12-05T09:00:00.000Z",
        address: "Jl. Contoh No. 1",
        createdAt: new Date().toISOString(),
      },
    };

    await broker.publish("order.created.v1", event);
    await broker.publish("order.created.v1", event);

    const row = await waitFor(async () => prisma.payment.findUnique({ where: { orderId } }));
    expect(row.orderId).toBe(orderId);
    expect(Number(row.amount)).toBe(150000);
    expect(row.status).toBe("PENDING");

    await wait(500);
    const payments = await prisma.payment.findMany({ where: { orderId } });
    expect(payments).toHaveLength(1);
    const processed = await prisma.processedEvent.findMany({ where: { eventId: event.eventId } });
    expect(processed).toHaveLength(1);
  });
});
