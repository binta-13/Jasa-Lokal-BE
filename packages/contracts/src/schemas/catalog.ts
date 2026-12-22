import { z } from "zod";

export const priceTypeSchema = z.enum(["FIXED", "HOURLY"]);

export const createCategoryRequestSchema = z.object({
  name: z.string().min(1).max(120),
  slug: z.string().min(1).max(120),
  parentId: z.string().uuid().optional(),
});

export const createServiceRequestSchema = z.object({
  categoryId: z.string().uuid(),
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(5000),
  priceType: priceTypeSchema,
  price: z.number().int().positive(),
});

export const updateServiceRequestSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().min(1).max(5000).optional(),
  price: z.number().int().positive().optional(),
  isActive: z.boolean().optional(),
});

export const catalogServiceSchema = z.object({
  id: z.string().uuid(),
  providerId: z.string().uuid(),
  categoryId: z.string().uuid(),
  title: z.string(),
  description: z.string(),
  priceType: priceTypeSchema,
  price: z.number().int(),
  isActive: z.boolean(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type CreateServiceRequest = z.infer<typeof createServiceRequestSchema>;
export type UpdateServiceRequest = z.infer<typeof updateServiceRequestSchema>;
