import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../../src/generated/client";
import { PrismaPaymentRepository } from "../../src/modules/payments/infrastructure/prisma-payment.repository";
import { Payment } from "../../src/modules/payments/domain/payment.entity";
import { OutboxPublisher, RabbitBroker } from "@jasakita/service-kit";
import { signWebhookPayload } from "../../src/shared/signature";
import { buildApp } from "../../src/app";
import { env } from "../../src/env";
import { ProcessWebhookUseCase } from "../../src/modules/payments/application/process-webhook.usecase";

const brokerUrl = process.env.MESSAGE_BROKER_URL ?? env.MESSAGE_BROKER_URL;
const dbUrl = process.env.PAYMENT_DATABASE_URL ?? env.PAYMENT_DATABASE_URL;

function waitFor<T>(fn: () => Promise<T | null>, timeoutMs = 10_000): Promise<T> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const v = await fn();
        if (v !== null) return resolve(v);
      } catch {
        // retry
      }
      if (Date.now() - start > timeoutMs) return reject(new Error("timeout waiting for condition"));
      setTimeout(tick, 200);
    };
    void tick();
  });
}

describe("payment integration (db + broker)", () => {
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  const broker = new RabbitBroker(brokerUrl);
  const payments = new PrismaPaymentRepository(prisma);

  beforeAll(async () => {
    await broker.connectWithRetry(15);
  });

  afterAll(async () => {
    await broker.close();
    await prisma.$disconnect();
  });

  it("publishes outbox event to broker and marks it published (ack-before-mark)", async () => {
    const eventType = "payment.test-outbox.v1";
    const eventId = randomUUID();
    const queue = `test.payment.outbox.${randomUUID()}`;
    const received: unknown[] = [];

    await broker.consume(queue, [eventType], async (event) => {
      received.push(event);
    });

    const row = await prisma.outboxEvent.create({
      data: {
        aggregateType: "test",
        aggregateId: randomUUID(),
        eventType,
        payload: { eventId, eventType, data: { ok: true } },
      },
    });

    const publisher = new OutboxPublisher(prisma, broker, 60_000);
    await publisher.publishPending(50);

    const msg = await waitFor(async () => (received.length > 0 ? received[0] : null));
    expect((msg as { eventId: string }).eventId).toBe(eventId);

    const stored = await prisma.outboxEvent.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.publishedAt).not.toBeNull();
    expect(stored.attempts).toBeGreaterThanOrEqual(1);
  });

  it("processes webhook once and treats duplicate eventId as idempotent (real DB)", async () => {
    const orderId = randomUUID();
    const payment = Payment.create({
      orderId,
      customerId: randomUUID(),
      provider: "mock",
      amount: 150000,
      currency: "IDR",
    });

    await payments.createFromOrder({ payment, orderCreatedEventId: randomUUID() });

    const useCase = new ProcessWebhookUseCase(payments);
    const eventId = randomUUID();
    const body = {
      eventId,
      paymentId: payment.id,
      status: "PAID" as const,
      amount: 150000,
      currency: "IDR",
      externalRef: `gw-${randomUUID()}`,
    };

    const first = await useCase.execute(body, body as unknown as Record<string, unknown>);
    const second = await useCase.execute(body, body as unknown as Record<string, unknown>);

    expect(first.result).toBe("processed");
    expect(second.result).toBe("duplicate");

    const stored = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(stored.status).toBe("PAID");

    const webhookRows = await prisma.paymentWebhookEvent.findMany({ where: { eventId } });
    expect(webhookRows).toHaveLength(1);

    const outboxRows = await prisma.outboxEvent.findMany({
      where: { aggregateId: payment.id, eventType: "payment.succeeded.v1" },
    });
    // only the first processing wrote the outbox row
    expect(outboxRows.length).toBe(1);
  });

  it("accepts signed webhook via HTTP and is idempotent on duplicate delivery", async () => {
    const { app } = await buildApp();
    await app.ready();

    // create a payment row directly
    const orderId = randomUUID();
    const payment = Payment.create({
      orderId,
      customerId: randomUUID(),
      provider: "mock",
      amount: 99000,
      currency: "IDR",
    });
    await payments.createFromOrder({ payment, orderCreatedEventId: randomUUID() });

    const body = {
      eventId: randomUUID(),
      paymentId: payment.id,
      status: "PAID" as const,
      amount: 99000,
      currency: "IDR",
      externalRef: `gw-${randomUUID()}`,
    };
    const raw = JSON.stringify(body);
    const signature = signWebhookPayload(raw, env.PAYMENT_WEBHOOK_SECRET);

    const res1 = await app.inject({
      method: "POST",
      url: "/webhooks/payment",
      payload: raw,
      headers: { "content-type": "application/json", "x-payment-signature": signature },
    });
    const res2 = await app.inject({
      method: "POST",
      url: "/webhooks/payment",
      payload: raw,
      headers: { "content-type": "application/json", "x-payment-signature": signature },
    });

    expect(res1.statusCode).toBe(202);
    expect(res2.statusCode).toBe(202);
    expect((res1.json() as { data: { idempotent: boolean } }).data.idempotent).toBe(false);
    expect((res2.json() as { data: { idempotent: boolean } }).data.idempotent).toBe(true);

    const stored = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(stored.status).toBe("PAID");

    await app.close();
  });
});
