import { z } from "zod";

/**
 * Semua event lintas service menggunakan envelope yang sama. Payload domain
 * berada pada field `data`; field envelope tidak boleh dipakai untuk aturan
 * bisnis service tertentu.
 */
export const eventEnvelopeSchema = z.object({
  eventId: z.string().uuid(),
  eventType: z.string().min(1),
  version: z.literal(1),
  producer: z.string().min(1),
  occurredAt: z.string().datetime(),
  correlationId: z.string().optional(),
  data: z.record(z.string(), z.unknown()),
});

export type EventEnvelope = z.infer<typeof eventEnvelopeSchema>;

export function defineEvent<TType extends string, TData extends z.ZodTypeAny>(
  eventType: TType,
  data: TData,
) {
  return z.object({
    eventId: z.string().uuid(),
    eventType: z.literal(eventType),
    version: z.literal(1),
    producer: z.string().min(1),
    occurredAt: z.string().datetime(),
    correlationId: z.string().optional(),
    data,
  });
}

export type DomainEvent<TType extends string, TData> = {
  eventId: string;
  eventType: TType;
  version: 1;
  producer: string;
  occurredAt: string;
  correlationId?: string;
  data: TData;
};
