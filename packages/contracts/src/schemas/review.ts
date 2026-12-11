import { z } from "zod";

export const createReviewRequestSchema = z.object({
  orderId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(2000).optional(),
});

export const reviewSchema = z.object({
  reviewId: z.string().uuid(),
  orderId: z.string().uuid(),
  providerId: z.string().uuid(),
  customerId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().nullable(),
  createdAt: z.string().datetime(),
});

export const providerReviewsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(50).default(20),
});

export type CreateReviewRequest = z.infer<typeof createReviewRequestSchema>;
export type ReviewSnapshot = z.infer<typeof reviewSchema>;
