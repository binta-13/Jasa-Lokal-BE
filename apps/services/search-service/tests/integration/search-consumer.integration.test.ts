import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../../src/generated/client";
import { PrismaSearchRepository } from "../../src/modules/search/infrastructure/prisma-search.repository";
import { registerSearchConsumers } from "../../src/modules/search/infrastructure/search.consumers";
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

describe("search consumers (real broker + db)", () => {
  const prisma = new PrismaClient({ datasources: { db: { url: env.SEARCH_DATABASE_URL } } });
  const repo = new PrismaSearchRepository(prisma);
  const broker = new RabbitBroker(env.MESSAGE_BROKER_URL);

  beforeAll(async () => {
    await prisma.$connect();
    await broker.connectWithRetry(15);
    await registerSearchConsumers(broker, repo, logger);
  });
  afterAll(async () => {
    await broker.close();
    await prisma.$disconnect();
  });

  it("indexes provider.approved and service.updated once (idempotent)", async () => {
    const providerId = randomUUID();
    const serviceId = randomUUID();
    const providerEvent = {
      eventId: randomUUID(),
      eventType: "provider.profile-approved.v1",
      version: 1,
      producer: "provider-service",
      occurredAt: new Date().toISOString(),
      data: {
        providerId,
        userId: randomUUID(),
        displayName: "Budi Jasa",
        city: "Bandung",
        ratingAvg: 4.5,
        ratingCount: 2,
        approvedAt: new Date().toISOString(),
      },
    };
    const serviceEvent = {
      eventId: randomUUID(),
      eventType: "catalog.service-updated.v1",
      version: 1,
      producer: "catalog-service",
      occurredAt: new Date().toISOString(),
      data: {
        serviceId,
        providerId,
        categoryId: randomUUID(),
        title: "Cuci AC",
        description: "Cuci AC rumah",
        priceType: "FIXED",
        price: 150000,
        isActive: true,
        action: "CREATED",
        updatedAt: new Date().toISOString(),
      },
    };

    await broker.publish(providerEvent.eventType, providerEvent);
    await broker.publish(providerEvent.eventType, providerEvent);
    await broker.publish(serviceEvent.eventType, serviceEvent);
    await broker.publish(serviceEvent.eventType, serviceEvent);

    const provider = await waitFor(async () =>
      prisma.searchProvider.findUnique({ where: { providerId } }),
    );
    expect(provider.displayName).toBe("Budi Jasa");
    const service = await waitFor(async () =>
      prisma.searchService.findUnique({ where: { serviceId } }),
    );
    expect(service.title).toBe("Cuci AC");

    await wait(500);
    expect(
      (await prisma.processedEvent.findMany({ where: { eventId: providerEvent.eventId } })).length,
    ).toBe(1);
    expect(
      (await prisma.processedEvent.findMany({ where: { eventId: serviceEvent.eventId } })).length,
    ).toBe(1);
  });

  it("applies review.created once (rating not double-counted)", async () => {
    const providerId = randomUUID();
    // seed provider
    await prisma.searchProvider.create({
      data: {
        providerId,
        displayName: "Ani",
        city: "Jakarta",
        ratingAvg: 4,
        ratingCount: 1,
        verified: true,
        updatedAt: new Date(),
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
      const p = await prisma.searchProvider.findUnique({ where: { providerId } });
      return p && p.ratingCount === 2 ? p : null;
    });
    expect(Number(row.ratingAvg)).toBeCloseTo(4.5, 1);
    await wait(500);
    const p2 = await prisma.searchProvider.findUnique({ where: { providerId } });
    expect(p2?.ratingCount).toBe(2); // not 3
  });
});
