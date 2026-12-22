import { z } from "zod";
import { defineEvent, type DomainEvent } from "./envelope";

export const catalogServiceUpdatedEventSchema = defineEvent(
  "catalog.service-updated.v1",
  z.object({
    serviceId: z.string().uuid(),
    providerId: z.string().uuid(),
    categoryId: z.string().uuid(),
    title: z.string().min(1),
    description: z.string(),
    priceType: z.enum(["FIXED", "HOURLY"]),
    price: z.number().int().nonnegative(),
    isActive: z.boolean(),
    action: z.enum(["CREATED", "UPDATED", "DEACTIVATED"]),
    updatedAt: z.string().datetime(),
  }),
);

export type CatalogServiceUpdatedEvent = DomainEvent<
  "catalog.service-updated.v1",
  z.infer<typeof catalogServiceUpdatedEventSchema>["data"]
>;
