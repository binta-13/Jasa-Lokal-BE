import { z } from "zod";

export const paymentStatusSchema = z.enum(["PENDING", "PAID", "FAILED", "EXPIRED", "REFUNDED"]);

export const createPaymentIntentRequestSchema = z.object({
  orderId: z.string().uuid(),
  amount: z.number().int().positive(),
  currency: z.string().length(3).default("IDR"),
  idempotencyKey: z.string().min(8).max(128),
});

export const paymentWebhookRequestSchema = z.object({
  eventId: z.string().uuid(),
  paymentId: z.string().uuid(),
  status: z.enum(["PAID", "FAILED", "EXPIRED", "REFUNDED"]),
  amount: z.number().int().positive(),
  currency: z.string().length(3),
  externalRef: z.string().min(1).max(200).optional(),
  reason: z.string().max(500).optional(),
});

export const paymentSchema = z.object({
  paymentId: z.string().uuid(),
  orderId: z.string().uuid(),
  provider: z.string(),
  externalRef: z.string().nullable(),
  amount: z.number().int().positive(),
  currency: z.string().length(3),
  status: paymentStatusSchema,
  paidAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type PaymentStatus = z.infer<typeof paymentStatusSchema>;
export type CreatePaymentIntentRequest = z.infer<typeof createPaymentIntentRequestSchema>;
export type PaymentWebhookRequest = z.infer<typeof paymentWebhookRequestSchema>;
export type PaymentSnapshot = z.infer<typeof paymentSchema>;
