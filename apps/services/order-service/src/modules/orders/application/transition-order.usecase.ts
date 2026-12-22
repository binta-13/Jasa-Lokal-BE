import type { AuthContext } from "@jasakita/service-kit";
import { createEventEnvelope } from "@jasakita/service-kit";
import type { OrderActor, OrderEvent } from "../domain/order-status";
import { OrderForbiddenError, OrderNotFoundError } from "../domain/order.errors";
import type { OrderRepository, OutboxEventInput } from "./order.repository";
import type { ProviderClient } from "../infrastructure/provider.client";

const providerEvents: OrderEvent[] = ["ACCEPT", "REJECT", "START", "COMPLETE"];
const customerEvents: OrderEvent[] = ["REVIEW"];
const systemOnlyEvents: OrderEvent[] = ["PAYMENT_SUCCEEDED", "PAYMENT_FAILED", "EXPIRE"];

export class TransitionOrderUseCase {
  constructor(
    private readonly orders: OrderRepository,
    private readonly providers: ProviderClient,
  ) {}

  async execute(orderId: string, event: OrderEvent, context: AuthContext, requestId?: string) {
    if (systemOnlyEvents.includes(event)) {
      throw new OrderForbiddenError("Event ini hanya boleh diproses oleh sistem");
    }

    const order = await this.orders.findById(orderId);
    if (!order) throw new OrderNotFoundError(orderId);

    const actor = await this.resolveActor(
      order.customerId,
      order.providerId,
      event,
      context,
      requestId,
    );
    const expectedStatus = order.status;
    const transition = order.transition(event, actor);

    const outbox: OutboxEventInput[] = [];
    const now = new Date().toISOString();

    outbox.push({
      eventType: "order.status-changed.v1",
      payload: createEventEnvelope({
        eventType: "order.status-changed.v1",
        producer: "order-service",
        correlationId: requestId,
        data: {
          orderId: order.id,
          from: transition.from,
          to: transition.to,
          event,
          actorId: context.userId,
          changedAt: now,
        },
      }),
    });

    if (event === "ACCEPT") {
      outbox.push({
        eventType: "order.accepted.v1",
        payload: createEventEnvelope({
          eventType: "order.accepted.v1",
          producer: "order-service",
          correlationId: requestId,
          data: {
            orderId: order.id,
            providerId: order.providerId,
            acceptedAt: now,
          },
        }),
      });
    }

    if (event === "COMPLETE") {
      outbox.push({
        eventType: "order.completed.v1",
        payload: createEventEnvelope({
          eventType: "order.completed.v1",
          producer: "order-service",
          correlationId: requestId,
          data: {
            orderId: order.id,
            customerId: order.customerId,
            providerId: order.providerId,
            completedAt: now,
          },
        }),
      });
    }

    if (event === "CANCEL" || event === "PAYMENT_FAILED") {
      outbox.push({
        eventType: "order.cancelled.v1",
        payload: createEventEnvelope({
          eventType: "order.cancelled.v1",
          producer: "order-service",
          correlationId: requestId,
          data: {
            orderId: order.id,
            cancelledBy: actor,
            reason: event === "PAYMENT_FAILED" ? "Pembayaran gagal" : "Order dibatalkan",
            cancelledAt: now,
          },
        }),
      });
    }

    await this.orders.transition({
      order,
      expectedStatus,
      event,
      actor,
      audit: {
        actorId: context.userId,
        action: event,
        fromValue: transition.from,
        toValue: transition.to,
        metadata: { event },
      },
      outbox,
    });

    return order.toSnapshot();
  }

  private async resolveActor(
    customerId: string,
    providerId: string,
    event: OrderEvent,
    context: AuthContext,
    requestId?: string,
  ): Promise<OrderActor> {
    if (providerEvents.includes(event)) {
      const provider = await this.providers.getMine(context.authorization, requestId);
      if (!provider || provider.id !== providerId) throw new OrderForbiddenError();
      return "PROVIDER";
    }

    if (customerEvents.includes(event)) {
      if (context.userId !== customerId) throw new OrderForbiddenError();
      return "CUSTOMER";
    }

    if (event === "CANCEL") {
      if (context.role === "ADMIN") return "ADMIN";
      if (context.userId === customerId) return "CUSTOMER";
      const provider = await this.providers.getMine(context.authorization, requestId);
      if (provider && provider.id === providerId) return "PROVIDER";
    }

    throw new OrderForbiddenError();
  }
}
