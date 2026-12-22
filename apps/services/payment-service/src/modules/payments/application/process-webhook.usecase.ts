import type { PaymentWebhookRequest, PaymentStatus } from "@jasakita/contracts";
import { createEventEnvelope } from "@jasakita/service-kit";
import { PaymentConflictError, PaymentNotFoundError } from "../domain/payment.errors";
import type { PaymentRepository, OutboxEventInput } from "./payment.repository";

export class ProcessWebhookUseCase {
  constructor(private readonly payments: PaymentRepository) {}

  async execute(body: PaymentWebhookRequest, rawPayload: Record<string, unknown>) {
    const payment = await this.payments.findById(body.paymentId);
    if (!payment) throw new PaymentNotFoundError(body.paymentId);

    if (payment.amount !== body.amount || payment.currency !== body.currency) {
      throw new PaymentConflictError("Nominal atau mata uang webhook tidak sesuai payment intent");
    }

    const nextStatus = body.status as PaymentStatus;
    if (payment.status === nextStatus) {
      return { payment: payment.toSnapshot(), result: "duplicate" as const };
    }

    const expectedStatus = payment.status;
    payment.attachExternalRef(body.externalRef);
    const transition = payment.transitionTo(nextStatus);
    const now = new Date().toISOString();
    const outbox: OutboxEventInput[] = [];

    if (nextStatus === "PAID") {
      const event = createEventEnvelope({
        eventType: "payment.succeeded.v1",
        producer: "payment-service",
        data: {
          paymentId: payment.id,
          orderId: payment.orderId,
          amount: payment.amount,
          currency: payment.currency,
          paidAt: payment.paidAt?.toISOString() ?? now,
        },
      });
      outbox.push({ eventType: event.eventType, payload: event });
    }

    if (nextStatus === "FAILED" || nextStatus === "EXPIRED") {
      const event = createEventEnvelope({
        eventType: "payment.failed.v1",
        producer: "payment-service",
        data: {
          paymentId: payment.id,
          orderId: payment.orderId,
          amount: payment.amount,
          currency: payment.currency,
          reason: body.reason ?? (nextStatus === "EXPIRED" ? "Payment expired" : "Payment failed"),
          failedAt: now,
        },
      });
      outbox.push({ eventType: event.eventType, payload: event });
    }

    if (nextStatus === "REFUNDED") {
      const event = createEventEnvelope({
        eventType: "payment.refunded.v1",
        producer: "payment-service",
        data: {
          paymentId: payment.id,
          orderId: payment.orderId,
          amount: payment.amount,
          currency: payment.currency,
          refundedAt: now,
        },
      });
      outbox.push({ eventType: event.eventType, payload: event });
    }

    const result = await this.payments.processWebhook({
      payment,
      expectedStatus,
      eventId: body.eventId,
      eventType: `payment.webhook.${nextStatus.toLowerCase()}.v1`,
      payload: rawPayload,
      outbox,
    });

    return {
      payment: payment.toSnapshot(),
      result,
      transition,
    };
  }
}
