import type { OrderActor, OrderEvent, OrderStatus } from "../domain/order-status";
import type { Order } from "../domain/order.entity";

export type OutboxEventInput = {
  eventType: string;
  payload: Record<string, unknown>;
};

export type AuditInput = {
  actorId: string | null;
  action: string;
  fromValue?: string | null;
  toValue?: string | null;
  metadata?: Record<string, unknown>;
};

export type ListOrdersInput = {
  customerId?: string;
  providerId?: string;
  page: number;
  pageSize: number;
};

export type PaymentResultInput = {
  eventId: string;
  eventType: "payment.succeeded.v1" | "payment.failed.v1";
  orderId: string;
  actorId: string | null;
};

export type ReviewResultInput = {
  eventId: string;
  eventType: "review.created.v1";
  orderId: string;
  customerId: string;
};

export interface OrderRepository {
  create(order: Order, audit: AuditInput, outbox: OutboxEventInput[]): Promise<void>;
  findById(id: string): Promise<Order | null>;
  list(input: ListOrdersInput): Promise<{ items: Order[]; total: number }>;
  transition(input: {
    order: Order;
    expectedStatus: OrderStatus;
    event: OrderEvent;
    actor: OrderActor;
    audit: AuditInput;
    outbox: OutboxEventInput[];
  }): Promise<void>;
  applyPaymentResult(input: PaymentResultInput): Promise<"processed" | "ignored">;
  applyReviewResult(input: ReviewResultInput): Promise<"processed" | "ignored">;
}
