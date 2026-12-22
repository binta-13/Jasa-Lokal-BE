import { orderCompletedEventSchema } from "@jasakita/contracts";
import type { FastifyBaseLogger } from "fastify";
import type { RabbitBroker } from "@jasakita/service-kit";
import type { RegisterOrderCompletedUseCase } from "../application/register-order-completed.usecase";

export async function registerOrderCompletedConsumer(
  broker: RabbitBroker,
  useCase: RegisterOrderCompletedUseCase,
  logger: FastifyBaseLogger,
): Promise<void> {
  await broker.consume("review-service.order-completed", ["order.completed.v1"], async (raw) => {
    const event = orderCompletedEventSchema.parse(raw);
    const result = await useCase.execute(event);
    logger.info(
      { orderId: event.data.orderId, result },
      "Order completed consumed for review eligibility",
    );
  });
}
