import { z } from "zod";
import { defineEvent, type DomainEvent } from "./envelope";
import { orderStatusSchema } from "../schemas/order";

export const orderCreatedEventSchema = defineEvent(
  "order.created.v1",
  z.object({
    orderId: z.string().uuid(),
    customerId: z.string().uuid(),
    providerId: z.string().uuid(),
    serviceId: z.string().uuid(),
    serviceTitle: z.string().min(1),
    totalPrice: z.number().int().nonnegative(),
    currency: z.string().length(3),
    scheduledAt: z.string().datetime(),
    address: z.string().min(1),
    createdAt: z.string().datetime(),
  }),
);

export const orderAcceptedEventSchema = defineEvent(
  "order.accepted.v1",
  z.object({
    orderId: z.string().uuid(),
    providerId: z.string().uuid(),
    acceptedAt: z.string().datetime(),
  }),
);

export const orderCompletedEventSchema = defineEvent(
  "order.completed.v1",
  z.object({
    orderId: z.string().uuid(),
    customerId: z.string().uuid(),
    providerId: z.string().uuid(),
    completedAt: z.string().datetime(),
  }),
);

export const orderCancelledEventSchema = defineEvent(
  "order.cancelled.v1",
  z.object({
    orderId: z.string().uuid(),
    cancelledBy: z.enum(["CUSTOMER", "PROVIDER", "SYSTEM", "ADMIN"]),
    reason: z.string().min(1),
    cancelledAt: z.string().datetime(),
  }),
);

export const orderStatusChangedEventSchema = defineEvent(
  "order.status-changed.v1",
  z.object({
    orderId: z.string().uuid(),
    from: orderStatusSchema,
    to: orderStatusSchema,
    event: z.string().min(1),
    actorId: z.string().uuid().nullable(),
    changedAt: z.string().datetime(),
  }),
);

export type OrderCreatedEvent = DomainEvent<
  "order.created.v1",
  z.infer<typeof orderCreatedEventSchema>["data"]
>;
export type OrderAcceptedEvent = DomainEvent<
  "order.accepted.v1",
  z.infer<typeof orderAcceptedEventSchema>["data"]
>;
export type OrderCompletedEvent = DomainEvent<
  "order.completed.v1",
  z.infer<typeof orderCompletedEventSchema>["data"]
>;
export type OrderCancelledEvent = DomainEvent<
  "order.cancelled.v1",
  z.infer<typeof orderCancelledEventSchema>["data"]
>;
export type OrderStatusChangedEvent = DomainEvent<
  "order.status-changed.v1",
  z.infer<typeof orderStatusChangedEventSchema>["data"]
>;
