import { defineEvent, type DomainEvent } from "./envelope";
import { z } from "zod";

export const userRegisteredEventSchema = defineEvent(
  "identity.user-registered.v1",
  z.object({
    userId: z.string().uuid(),
    name: z.string().min(1),
    email: z.string().email(),
    role: z.enum(["USER", "ADMIN"]),
    registeredAt: z.string().datetime(),
  }),
);

export type UserRegisteredEvent = DomainEvent<
  "identity.user-registered.v1",
  z.infer<typeof userRegisteredEventSchema>["data"]
>;
