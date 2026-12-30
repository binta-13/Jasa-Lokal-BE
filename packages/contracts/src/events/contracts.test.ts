import { describe, expect, it } from "vitest";
import {
  eventSchemasByType,
  parseDomainEvent,
  paymentSucceededEventSchema,
  reviewCreatedEventSchema,
} from "../index";

const base = {
  eventId: "0f7f7f7f-7f7f-4f7f-8f7f-7f7f7f7f7f7f",
  version: 1 as const,
  producer: "test-service",
  occurredAt: "2026-12-04T10:00:00.000Z",
};

const samples: Record<keyof typeof eventSchemasByType, unknown> = {
  "identity.user-registered.v1": {
    ...base,
    eventType: "identity.user-registered.v1",
    producer: "auth-service",
    data: {
      userId: "11111111-1111-4111-8111-111111111111",
      name: "Budi",
      email: "budi@example.com",
      role: "USER",
      registeredAt: "2026-12-04T10:00:00.000Z",
    },
  },
  "provider.profile-approved.v1": {
    ...base,
    eventType: "provider.profile-approved.v1",
    producer: "provider-service",
    data: {
      providerId: "33333333-3333-4333-8333-333333333333",
      userId: "11111111-1111-4111-8111-111111111111",
      displayName: "Budi Jasa",
      city: "Bandung",
      ratingAvg: 4.5,
      ratingCount: 2,
      approvedAt: "2026-12-04T10:00:00.000Z",
    },
  },
  "provider.profile-rejected.v1": {
    ...base,
    eventType: "provider.profile-rejected.v1",
    producer: "provider-service",
    data: {
      providerId: "33333333-3333-4333-8333-333333333333",
      userId: "11111111-1111-4111-8111-111111111111",
      reason: "Dokumen tidak lengkap",
      rejectedAt: "2026-12-04T10:00:00.000Z",
    },
  },
  "provider.profile-updated.v1": {
    ...base,
    eventType: "provider.profile-updated.v1",
    producer: "provider-service",
    data: {
      providerId: "33333333-3333-4333-8333-333333333333",
      userId: "11111111-1111-4111-8111-111111111111",
      displayName: "Budi Jasa",
      city: "Bandung",
      updatedAt: "2026-12-04T10:00:00.000Z",
    },
  },
  "catalog.service-updated.v1": {
    ...base,
    eventType: "catalog.service-updated.v1",
    producer: "catalog-service",
    data: {
      serviceId: "44444444-4444-4444-8444-444444444444",
      providerId: "33333333-3333-4333-8333-333333333333",
      categoryId: "55555555-5555-4555-8555-555555555555",
      title: "Cuci AC",
      description: "Cuci AC rumah",
      priceType: "FIXED",
      price: 150000,
      isActive: true,
      action: "CREATED",
      updatedAt: "2026-12-04T10:00:00.000Z",
    },
  },
  "order.created.v1": {
    ...base,
    eventType: "order.created.v1",
    producer: "order-service",
    data: {
      orderId: "66666666-6666-4666-8666-666666666666",
      customerId: "11111111-1111-4111-8111-111111111111",
      providerId: "33333333-3333-4333-8333-333333333333",
      serviceId: "44444444-4444-4444-8444-444444444444",
      serviceTitle: "Cuci AC",
      totalPrice: 150000,
      currency: "IDR",
      scheduledAt: "2026-12-05T09:00:00.000Z",
      address: "Jl. Contoh No. 1",
      createdAt: "2026-12-04T10:00:00.000Z",
    },
  },
  "order.accepted.v1": {
    ...base,
    eventType: "order.accepted.v1",
    producer: "order-service",
    data: {
      orderId: "66666666-6666-4666-8666-666666666666",
      providerId: "33333333-3333-4333-8333-333333333333",
      acceptedAt: "2026-12-04T10:00:00.000Z",
    },
  },
  "order.completed.v1": {
    ...base,
    eventType: "order.completed.v1",
    producer: "order-service",
    data: {
      orderId: "66666666-6666-4666-8666-666666666666",
      customerId: "11111111-1111-4111-8111-111111111111",
      providerId: "33333333-3333-4333-8333-333333333333",
      completedAt: "2026-12-04T10:00:00.000Z",
    },
  },
  "order.cancelled.v1": {
    ...base,
    eventType: "order.cancelled.v1",
    producer: "order-service",
    data: {
      orderId: "66666666-6666-4666-8666-666666666666",
      cancelledBy: "CUSTOMER",
      reason: "Berubah pikiran",
      cancelledAt: "2026-12-04T10:00:00.000Z",
    },
  },
  "order.status-changed.v1": {
    ...base,
    eventType: "order.status-changed.v1",
    producer: "order-service",
    data: {
      orderId: "66666666-6666-4666-8666-666666666666",
      from: "PAID",
      to: "ACCEPTED",
      event: "ACCEPT",
      actorId: "11111111-1111-4111-8111-111111111111",
      changedAt: "2026-12-04T10:00:00.000Z",
    },
  },
  "payment.succeeded.v1": {
    ...base,
    eventType: "payment.succeeded.v1",
    producer: "payment-service",
    data: {
      paymentId: "77777777-7777-4777-8777-777777777777",
      orderId: "66666666-6666-4666-8666-666666666666",
      amount: 150000,
      currency: "IDR",
      paidAt: "2026-12-04T10:00:00.000Z",
    },
  },
  "payment.failed.v1": {
    ...base,
    eventType: "payment.failed.v1",
    producer: "payment-service",
    data: {
      paymentId: "77777777-7777-4777-8777-777777777777",
      orderId: "66666666-6666-4666-8666-666666666666",
      amount: 150000,
      currency: "IDR",
      reason: "Declined",
      failedAt: "2026-12-04T10:00:00.000Z",
    },
  },
  "payment.refunded.v1": {
    ...base,
    eventType: "payment.refunded.v1",
    producer: "payment-service",
    data: {
      paymentId: "77777777-7777-4777-8777-777777777777",
      orderId: "66666666-6666-4666-8666-666666666666",
      amount: 150000,
      currency: "IDR",
      refundedAt: "2026-12-04T10:00:00.000Z",
    },
  },
  "review.created.v1": {
    ...base,
    eventType: "review.created.v1",
    producer: "review-service",
    data: {
      reviewId: "88888888-8888-4888-8888-888888888888",
      orderId: "66666666-6666-4666-8666-666666666666",
      providerId: "33333333-3333-4333-8333-333333333333",
      customerId: "11111111-1111-4111-8111-111111111111",
      rating: 5,
      comment: "Mantap",
      createdAt: "2026-12-04T10:00:00.000Z",
    },
  },
};

describe("public event contracts", () => {
  it("has a sample for every registered event type", () => {
    const registered = Object.keys(eventSchemasByType).sort();
    const covered = Object.keys(samples).sort();
    expect(covered).toEqual(registered);
  });

  for (const [eventType, schema] of Object.entries(eventSchemasByType)) {
    it(`validates ${eventType} and parseDomainEvent routes it`, () => {
      const sample = samples[eventType as keyof typeof samples];
      expect(schema.parse(sample)).toMatchObject({ eventType, version: 1 });
      expect(parseDomainEvent(sample)).toMatchObject({ eventType });
    });
  }

  it("rejects an unsupported event type", () => {
    expect(() => parseDomainEvent({ ...base, eventType: "unknown.v1", data: {} })).toThrow();
  });

  it("requires integer money for payment events", () => {
    const event = {
      ...(samples["payment.succeeded.v1"] as Record<string, unknown>),
      data: {
        ...(samples["payment.succeeded.v1"] as { data: object }).data,
        amount: 150000.5,
      },
    };
    expect(() => paymentSucceededEventSchema.parse(event)).toThrow();
  });

  it("rejects invalid rating on review.created.v1", () => {
    const event = {
      ...(samples["review.created.v1"] as Record<string, unknown>),
      data: { ...(samples["review.created.v1"] as { data: object }).data, rating: 6 },
    };
    expect(() => reviewCreatedEventSchema.parse(event)).toThrow();
  });
});
