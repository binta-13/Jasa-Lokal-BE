import { z } from "zod";

export const orderStatusSchema = z.enum([
  "PENDING_PAYMENT",
  "PAID",
  "ACCEPTED",
  "IN_PROGRESS",
  "COMPLETED",
  "REVIEWED",
  "REJECTED",
  "CANCELLED",
  "EXPIRED",
]);

export const orderActorSchema = z.enum(["CUSTOMER", "PROVIDER", "SYSTEM", "ADMIN"]);

export const orderEventSchema = z.enum([
  "PAYMENT_SUCCEEDED",
  "PAYMENT_FAILED",
  "ACCEPT",
  "REJECT",
  "START",
  "COMPLETE",
  "REVIEW",
  "CANCEL",
  "EXPIRE",
]);

export const orderSnapshotSchema = z.object({
  orderId: z.string().uuid(),
  customerId: z.string().uuid(),
  providerId: z.string().uuid(),
  serviceId: z.string().uuid(),
  serviceTitle: z.string().min(1),
  totalPrice: z.number().int().nonnegative(),
  currency: z.string().length(3),
  status: orderStatusSchema,
  scheduledAt: z.string().datetime(),
  address: z.string().min(1),
  notes: z.string().nullable().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const createOrderRequestSchema = z.object({
  providerId: z.string().uuid(),
  serviceId: z.string().uuid(),
  scheduledAt: z.string().datetime(),
  address: z.string().min(5).max(500),
  notes: z.string().max(1000).optional(),
});

export const transitionOrderRequestSchema = z.object({
  event: orderEventSchema,
});

export type OrderStatus = z.infer<typeof orderStatusSchema>;
export type OrderActor = z.infer<typeof orderActorSchema>;
export type OrderEvent = z.infer<typeof orderEventSchema>;
export type OrderSnapshot = z.infer<typeof orderSnapshotSchema>;
export type CreateOrderRequest = z.infer<typeof createOrderRequestSchema>;
