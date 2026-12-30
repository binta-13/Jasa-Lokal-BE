import { z } from "zod";
import { userRegisteredEventSchema } from "./identity";
import {
  providerProfileApprovedEventSchema,
  providerProfileRejectedEventSchema,
  providerProfileUpdatedEventSchema,
} from "./provider";
import { catalogServiceUpdatedEventSchema } from "./catalog";
import {
  orderAcceptedEventSchema,
  orderCancelledEventSchema,
  orderCompletedEventSchema,
  orderCreatedEventSchema,
  orderStatusChangedEventSchema,
} from "./order";
import {
  paymentFailedEventSchema,
  paymentRefundedEventSchema,
  paymentSucceededEventSchema,
} from "./payment";
import { reviewCreatedEventSchema } from "./review";

export const eventSchemasByType = {
  "identity.user-registered.v1": userRegisteredEventSchema,
  "provider.profile-approved.v1": providerProfileApprovedEventSchema,
  "provider.profile-rejected.v1": providerProfileRejectedEventSchema,
  "provider.profile-updated.v1": providerProfileUpdatedEventSchema,
  "catalog.service-updated.v1": catalogServiceUpdatedEventSchema,
  "order.created.v1": orderCreatedEventSchema,
  "order.accepted.v1": orderAcceptedEventSchema,
  "order.completed.v1": orderCompletedEventSchema,
  "order.cancelled.v1": orderCancelledEventSchema,
  "order.status-changed.v1": orderStatusChangedEventSchema,
  "payment.succeeded.v1": paymentSucceededEventSchema,
  "payment.failed.v1": paymentFailedEventSchema,
  "payment.refunded.v1": paymentRefundedEventSchema,
  "review.created.v1": reviewCreatedEventSchema,
} as const;

export type SupportedEventType = keyof typeof eventSchemasByType;

export function parseDomainEvent(input: unknown) {
  const base = z.object({ eventType: z.string() }).passthrough().parse(input);
  const schema = eventSchemasByType[base.eventType as SupportedEventType];
  if (!schema) throw new Error(`Event type tidak didukung: ${base.eventType}`);
  return schema.parse(input);
}
