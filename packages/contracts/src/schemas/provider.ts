import { z } from "zod";

export const verificationStatusSchema = z.enum(["PENDING", "VERIFIED", "REJECTED"]);

export const providerApplyRequestSchema = z.object({
  displayName: z.string().min(1).max(120),
  bio: z.string().max(1000).optional(),
  city: z.string().min(1).max(120),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});

export const availabilitySlotSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startTime: z.string().regex(/^\d{2}:\d{2}$/),
    endTime: z.string().regex(/^\d{2}:\d{2}$/),
  })
  .refine((slot) => slot.startTime < slot.endTime, {
    message: "startTime harus lebih kecil dari endTime",
  });

export const providerProfileSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  displayName: z.string(),
  bio: z.string().nullable(),
  city: z.string(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  verificationStatus: verificationStatusSchema,
  ratingAvg: z.number(),
  ratingCount: z.number().int(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type ProviderApplyRequest = z.infer<typeof providerApplyRequestSchema>;
export type AvailabilitySlot = z.infer<typeof availabilitySlotSchema>;
