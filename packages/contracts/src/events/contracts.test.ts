import { describe, expect, it } from "vitest";
import { orderCreatedEventSchema, paymentSucceededEventSchema, parseDomainEvent } from "../index";

const envelope = {
  eventId: "0f7f7f7f-7f7f-4f7f-8f7f-7f7f7f7f7f7f",
  version: 1 as const,
  producer: "order-service",
  occurredAt: "2026-12-04T10:00:00.000Z",
  data: {},
};

describe("public event contracts", () => {
  it("validates order.created.v1", () => {
    const event = {
      ...envelope,
      eventType: "order.created.v1",
      data: {
        orderId: "11111111-1111-4111-8111-111111111111",
        customerId: "22222222-2222-4222-8222-222222222222",
        providerId: "33333333-3333-4333-8333-333333333333",
        serviceId: "44444444-4444-4444-8444-444444444444",
        serviceTitle: "Cuci AC",
        totalPrice: 150000,
        currency: "IDR",
        scheduledAt: "2026-12-05T09:00:00.000Z",
        address: "Jl. Contoh No. 1",
        createdAt: "2026-12-04T10:00:00.000Z",
      },
    };

    expect(orderCreatedEventSchema.parse(event).eventType).toBe("order.created.v1");
    expect(parseDomainEvent(event).eventType).toBe("order.created.v1");
  });

  it("rejects an unsupported event type", () => {
    expect(() => parseDomainEvent({ ...envelope, eventType: "unknown.v1" })).toThrow();
  });

  it("requires integer money for payment events", () => {
    const event = {
      ...envelope,
      eventType: "payment.succeeded.v1",
      data: {
        paymentId: "55555555-5555-4555-8555-555555555555",
        orderId: "11111111-1111-4111-8111-111111111111",
        amount: 150000.5,
        currency: "IDR",
        paidAt: "2026-12-04T10:00:00.000Z",
      },
    };

    expect(() => paymentSucceededEventSchema.parse(event)).toThrow();
  });
});
