import type { Payment } from "../domain/payment.entity";
import type { PaymentStatus } from "@jasakita/contracts";

export type OutboxEventInput = {
  eventType: string;
  payload: Record<string, unknown>;
};

export type ProcessWebhookInput = {
  payment: Payment;
  expectedStatus: PaymentStatus;
  eventId: string;
  eventType: string;
  payload: Record<string, unknown>;
  outbox: OutboxEventInput[];
};

export interface PaymentRepository {
  createFromOrder(input: {
    payment: Payment;
    orderCreatedEventId: string;
  }): Promise<"created" | "exists">;

  findById(id: string): Promise<Payment | null>;
  findByOrderId(orderId: string): Promise<Payment | null>;

  processWebhook(input: ProcessWebhookInput): Promise<"processed" | "duplicate">;
}
