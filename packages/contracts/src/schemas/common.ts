import { z } from "zod";

export const errorCodeSchema = z.enum([
  "VALIDATION_ERROR",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "INVALID_CREDENTIALS",
  "EMAIL_ALREADY_REGISTERED",
  "DATABASE_UNAVAILABLE",
  "UPSTREAM_UNAVAILABLE",
  "UPSTREAM_TIMEOUT",
  "PAYMENT_INVALID_SIGNATURE",
  "PAYMENT_ALREADY_PROCESSED",
  "ORDER_INVALID_TRANSITION",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
]);

export const apiErrorSchema = z.object({
  code: errorCodeSchema.or(z.string()),
  message: z.string(),
  details: z.unknown().optional(),
});

export const apiMetaSchema = z
  .object({
    requestId: z.string().optional(),
    count: z.number().int().nonnegative().optional(),
    page: z.number().int().positive().optional(),
    pageSize: z.number().int().positive().optional(),
  })
  .passthrough();

export const apiResponseSchema = <T extends z.ZodTypeAny>(data: T) =>
  z.object({
    data,
    error: z.null(),
    meta: apiMetaSchema,
  });

export const apiErrorResponseSchema = z.object({
  data: z.null(),
  error: apiErrorSchema,
  meta: apiMetaSchema,
});

export type ApiErrorCode = z.infer<typeof errorCodeSchema>;
export type ApiError = z.infer<typeof apiErrorSchema>;
