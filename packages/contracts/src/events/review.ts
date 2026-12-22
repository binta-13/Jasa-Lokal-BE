import { z } from "zod";
import { defineEvent, type DomainEvent } from "./envelope";

export const reviewCreatedEventSchema = defineEvent(
  "review.created.v1",
  z.object({
    reviewId: z.string().uuid(),
    orderId: z.string().uuid(),
    providerId: z.string().uuid(),
    customerId: z.string().uuid(),
    rating: z.number().int().min(1).max(5),
    comment: z.string().max(2000).optional(),
    createdAt: z.string().datetime(),
  }),
);

export type ReviewCreatedEvent = DomainEvent<
  "review.created.v1",
  z.infer<typeof reviewCreatedEventSchema>["data"]
>;
