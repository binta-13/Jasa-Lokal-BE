import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../../src/generated/client";
import { registerReviewCreatedConsumer } from "../../src/modules/provider/infrastructure/review-created.consumer";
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

describe("provider review-created consumer (real broker + db)", () => {
  const prisma = new PrismaClient({ datasources: { db: { url: env.PROVIDER_DATABASE_URL } } });
  const broker = new RabbitBroker(env.MESSAGE_BROKER_URL);

  beforeAll(async () => {
    await prisma.$connect();
    await broker.connectWithRetry(15);
    await registerReviewCreatedConsumer(broker, prisma, logger);
  });
  afterAll(async () => {
    await broker.close();
    await prisma.$disconnect();
  });

  it("applies review rating once for duplicate review.created.v1 deliveries", async () => {
    const providerId = randomUUID();
    await prisma.providerProfile.create({
      data: {
        id: providerId,
        userId: randomUUID(),
        displayName: "Budi Jasa",
        city: "Bandung",
        ratingAvg: 0,
        ratingCount: 0,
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
        orderId: randomUUID(),
        providerId,
        customerId: randomUUID(),
        rating: 5,
        comment: "Mantap",
        createdAt: new Date().toISOString(),
      },
    };

    await broker.publish(event.eventType, event);
    await broker.publish(event.eventType, event);

    const row = await waitFor(async () => {
      const p = await prisma.providerProfile.findUnique({ where: { id: providerId } });
      return p && p.ratingCount === 1 ? p : null;
    });
    expect(Number(row.ratingAvg)).toBe(5);
    await wait(500);
    const p2 = await prisma.providerProfile.findUnique({ where: { id: providerId } });
    expect(p2?.ratingCount).toBe(1);
    const processed = await prisma.processedEvent.findMany({ where: { eventId: event.eventId } });
    expect(processed).toHaveLength(1);
  });
});
