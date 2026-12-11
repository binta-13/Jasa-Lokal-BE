import { orderCreatedEventSchema } from "@jasakita/contracts";
import type { FastifyBaseLogger } from "fastify";
import type { RabbitBroker } from "@jasakita/service-kit";
import type { CreatePaymentFromOrderUseCase } from "../application/create-payment-from-order.usecase";

export async function registerOrderCreatedConsumer(
  broker: RabbitBroker,
  useCase: CreatePaymentFromOrderUseCase,
  logger: FastifyBaseLogger,
): Promise<void> {
  await broker.consume("payment-service.order-created", ["order.created.v1"], async (raw) => {
    const event = orderCreatedEventSchema.parse(raw);
    const result = await useCase.execute(event);
    logger.info(
      { orderId: event.data.orderId, paymentId: result.payment.id, created: result.created },
      "Order created consumed",
    );
  });
}
