import { z } from "zod";
import { createOrderRequestSchema, orderEventSchema } from "@jasakita/contracts";

export const listOrdersQuerySchema = z.object({
  as: z.enum(["customer", "provider"]).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});

export const transitionOrderRequestSchema = z.object({
  event: orderEventSchema,
});

export { createOrderRequestSchema };
