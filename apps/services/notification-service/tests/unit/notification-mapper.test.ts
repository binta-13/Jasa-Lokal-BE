import { describe, expect, it } from "vitest";
import { mapEventToNotification } from "../../src/modules/notifications/domain/notification-mapper";

const envelope = {
  eventId: "0f7f7f7f-7f7f-4f7f-8f7f-7f7f7f7f7f7f",
  version: 1,
  producer: "order-service",
  occurredAt: "2026-12-04T10:00:00.000Z",
};

describe("notification mapper", () => {
  it("maps order.created.v1 to a customer notification", () => {
    const draft = mapEventToNotification({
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
    });

    expect(draft).not.toBeNull();
    expect(draft?.userId).toBe("22222222-2222-4222-8222-222222222222");
    expect(draft?.type).toBe("ORDER_CREATED");
  });

  it("ignores events without a clear recipient", () => {
    const draft = mapEventToNotification({
      ...envelope,
      eventType: "payment.succeeded.v1",
      data: {
        paymentId: "11111111-1111-4111-8111-111111111111",
        orderId: "22222222-2222-4222-8222-222222222222",
        amount: 150000,
        currency: "IDR",
        paidAt: "2026-12-04T10:00:00.000Z",
      },
    });

    expect(draft).toBeNull();
  });
});
