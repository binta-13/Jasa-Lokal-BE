import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../../src/generated/client";
import { PrismaReviewRepository } from "../../src/modules/reviews/infrastructure/prisma-review.repository";
import { RegisterOrderCompletedUseCase } from "../../src/modules/reviews/application/register-order-completed.usecase";
import { registerOrderCompletedConsumer } from "../../src/modules/reviews/infrastructure/order-completed.consumer";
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

describe("review order-completed consumer (real broker + db)", () => {
  const prisma = new PrismaClient({ datasources: { db: { url: env.REVIEW_DATABASE_URL } } });
  const repo = new PrismaReviewRepository(prisma);
  const broker = new RabbitBroker(env.MESSAGE_BROKER_URL);

  beforeAll(async () => {
    await prisma.$connect();
    await broker.connectWithRetry(15);
    await registerOrderCompletedConsumer(broker, new RegisterOrderCompletedUseCase(repo), logger);
  });
  afterAll(async () => {
    await broker.close();
    await prisma.$disconnect();
  });

  it("creates review eligibility once for duplicate order.completed.v1 deliveries", async () => {
    const orderId = randomUUID();
    const event = {
      eventId: randomUUID(),
      eventType: "order.completed.v1",
      version: 1,
      producer: "order-service",
      occurredAt: new Date().toISOString(),
      data: {
        orderId,
        customerId: randomUUID(),
        providerId: randomUUID(),
        completedAt: new Date().toISOString(),
      },
    };

    await broker.publish("order.completed.v1", event);
    await broker.publish("order.completed.v1", event);

    const row = await waitFor(async () =>
      prisma.reviewEligibility.findUnique({ where: { orderId } }),
    );
    expect(row.orderId).toBe(orderId);
    expect(row.customerId).toBe(event.data.customerId);

    await wait(500);
    const processed = await prisma.processedEvent.findMany({ where: { eventId: event.eventId } });
    expect(processed).toHaveLength(1);
    const eligibilities = await prisma.reviewEligibility.findMany({ where: { orderId } });
    expect(eligibilities).toHaveLength(1);
  });
});
