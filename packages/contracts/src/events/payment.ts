import { z } from "zod";
import { defineEvent, type DomainEvent } from "./envelope";

export const paymentSucceededEventSchema = defineEvent(
  "payment.succeeded.v1",
  z.object({
    paymentId: z.string().uuid(),
    orderId: z.string().uuid(),
    amount: z.number().int().positive(),
    currency: z.string().length(3),
    paidAt: z.string().datetime(),
  }),
);

export const paymentFailedEventSchema = defineEvent(
  "payment.failed.v1",
  z.object({
    paymentId: z.string().uuid(),
    orderId: z.string().uuid(),
    amount: z.number().int().positive(),
    currency: z.string().length(3),
    reason: z.string().min(1),
    failedAt: z.string().datetime(),
  }),
);

export const paymentRefundedEventSchema = defineEvent(
  "payment.refunded.v1",
  z.object({
    paymentId: z.string().uuid(),
    orderId: z.string().uuid(),
    amount: z.number().int().positive(),
    currency: z.string().length(3),
    refundedAt: z.string().datetime(),
  }),
);

export type PaymentSucceededEvent = DomainEvent<
  "payment.succeeded.v1",
  z.infer<typeof paymentSucceededEventSchema>["data"]
>;
export type PaymentFailedEvent = DomainEvent<
  "payment.failed.v1",
  z.infer<typeof paymentFailedEventSchema>["data"]
>;
export type PaymentRefundedEvent = DomainEvent<
  "payment.refunded.v1",
  z.infer<typeof paymentRefundedEventSchema>["data"]
>;
