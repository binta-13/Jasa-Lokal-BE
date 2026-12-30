import { z } from "zod";
import { defineEvent, type DomainEvent } from "./envelope";

export const providerProfileApprovedEventSchema = defineEvent(
  "provider.profile-approved.v1",
  z.object({
    providerId: z.string().uuid(),
    userId: z.string().uuid(),
    displayName: z.string().min(1),
    city: z.string().min(1).optional(),
    ratingAvg: z.number().min(0).max(5).optional(),
    ratingCount: z.number().int().nonnegative().optional(),
    approvedAt: z.string().datetime(),
  }),
);

export const providerProfileRejectedEventSchema = defineEvent(
  "provider.profile-rejected.v1",
  z.object({
    providerId: z.string().uuid(),
    userId: z.string().uuid(),
    reason: z.string().min(1),
    rejectedAt: z.string().datetime(),
  }),
);

export type ProviderProfileApprovedEvent = DomainEvent<
  "provider.profile-approved.v1",
  z.infer<typeof providerProfileApprovedEventSchema>["data"]
>;

export type ProviderProfileRejectedEvent = DomainEvent<
  "provider.profile-rejected.v1",
  z.infer<typeof providerProfileRejectedEventSchema>["data"]
>;


export const providerProfileUpdatedEventSchema = defineEvent(
  "provider.profile-updated.v1",
  z.object({
    providerId: z.string().uuid(),
    userId: z.string().uuid(),
    displayName: z.string().min(1),
    city: z.string().min(1).optional(),
    updatedAt: z.string().datetime(),
  }),
);

export type ProviderProfileUpdatedEvent = DomainEvent<
  "provider.profile-updated.v1",
  z.infer<typeof providerProfileUpdatedEventSchema>["data"]
>;