import { z } from "zod";

export const searchServicesQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  categoryId: z.string().uuid().optional(),
  providerId: z.string().uuid().optional(),
  city: z.string().trim().max(120).optional(),
  minPrice: z.coerce.number().int().nonnegative().optional(),
  maxPrice: z.coerce.number().int().nonnegative().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});

export const searchProvidersQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  city: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});

export const searchServiceResultSchema = z.object({
  serviceId: z.string().uuid(),
  providerId: z.string().uuid(),
  providerName: z.string().nullable(),
  city: z.string().nullable(),
  ratingAvg: z.number(),
  ratingCount: z.number().int(),
  categoryId: z.string().uuid(),
  title: z.string(),
  description: z.string(),
  priceType: z.enum(["FIXED", "HOURLY"]),
  price: z.number().int(),
  updatedAt: z.string().datetime(),
});

export const searchProviderResultSchema = z.object({
  providerId: z.string().uuid(),
  displayName: z.string(),
  city: z.string(),
  ratingAvg: z.number(),
  ratingCount: z.number().int(),
  verified: z.boolean(),
  updatedAt: z.string().datetime(),
});

export type SearchServiceResult = z.infer<typeof searchServiceResultSchema>;
export type SearchProviderResult = z.infer<typeof searchProviderResultSchema>;
