import { z } from "zod";

export const orderStatusSchema = z.enum([
  "PENDING", "ACCEPTED", "PAID", "IN_PROGRESS", "COMPLETED", "REVIEWED",
  "REJECTED", "CANCELLED", "EXPIRED",
]);

export const healthResponseSchema = z.object({
  data: z.object({ status: z.literal("ok"), service: z.string() }),
  error: z.null(),
  meta: z.record(z.string(), z.unknown()),
});

export const paymentSucceededEventSchema = z.object({
  eventId: z.string().uuid(),
  eventType: z.literal("payment.succeeded.v1"),
  occurredAt: z.string().datetime(),
  data: z.object({ orderId: z.string().uuid(), paymentId: z.string().uuid(), amount: z.number().positive(), currency: z.string().length(3) }),
});

export type OrderStatus = z.infer<typeof orderStatusSchema>;
export type PaymentSucceededEvent = z.infer<typeof paymentSucceededEventSchema>;
