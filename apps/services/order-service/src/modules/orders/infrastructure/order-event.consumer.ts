import {
  paymentFailedEventSchema,
  paymentSucceededEventSchema,
  reviewCreatedEventSchema,
} from "@jasakita/contracts";
import type { FastifyBaseLogger } from "fastify";
import type { RabbitBroker } from "@jasakita/service-kit";
import type { OrderRepository } from "../application/order.repository";

export async function registerPaymentResultConsumer(
  broker: RabbitBroker,
  orders: OrderRepository,
  logger: FastifyBaseLogger,
): Promise<void> {
  await broker.consume(
    "order-service.payment-result",
    ["payment.succeeded.v1", "payment.failed.v1"],
    async (raw) => {
      const eventType = (raw as { eventType?: string }).eventType;
      const event =
        eventType === "payment.succeeded.v1"
          ? paymentSucceededEventSchema.parse(raw)
          : paymentFailedEventSchema.parse(raw);

      const result = await orders.applyPaymentResult({
        eventId: event.eventId,
        eventType: event.eventType,
        orderId: event.data.orderId,
        actorId: null,
      });

      logger.info(
        { eventId: event.eventId, eventType: event.eventType, result },
        "Payment result consumed",
      );
    },
  );
}

export async function registerReviewConsumer(
  broker: RabbitBroker,
  orders: OrderRepository,
  logger: FastifyBaseLogger,
): Promise<void> {
  await broker.consume("order-service.review-created", ["review.created.v1"], async (raw) => {
    const event = reviewCreatedEventSchema.parse(raw);
    const result = await orders.applyReviewResult({
      eventId: event.eventId,
      eventType: event.eventType,
      orderId: event.data.orderId,
      customerId: event.data.customerId,
    });

    logger.info(
      { eventId: event.eventId, orderId: event.data.orderId, result },
      "Review result consumed",
    );
  });
}
