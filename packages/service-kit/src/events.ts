import { randomUUID } from "node:crypto";

export type OutboxEventInput = {
  eventType: string;
  payload: Record<string, unknown>;
  occurredAt?: Date;
  correlationId?: string;
};

export type EventEnvelope = {
  eventId: string;
  eventType: string;
  version: 1;
  producer: string;
  occurredAt: string;
  correlationId?: string;
  data: Record<string, unknown>;
};

export function createEventEnvelope(input: {
  eventType: string;
  producer: string;
  data: Record<string, unknown>;
  correlationId?: string;
  occurredAt?: Date;
}): EventEnvelope {
  const occurredAt = input.occurredAt ?? new Date();
  return {
    eventId: randomUUID(),
    eventType: input.eventType,
    version: 1,
    producer: input.producer,
    occurredAt: occurredAt.toISOString(),
    ...(input.correlationId ? { correlationId: input.correlationId } : {}),
    data: input.data,
  };
}
