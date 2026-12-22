import type { FastifyBaseLogger } from "fastify";
import type { RabbitBroker } from "@jasakita/service-kit";
import type { CreateNotificationFromEventUseCase } from "../application/notification.usecases";
import { mapEventToNotification } from "../domain/notification-mapper";

const subscribedEvents = [
  "identity.user-registered.v1",
  "provider.profile-approved.v1",
  "provider.profile-rejected.v1",
  "order.created.v1",
  "order.completed.v1",
  "review.created.v1",
];

export async function registerNotificationConsumers(
  broker: RabbitBroker,
  createNotification: CreateNotificationFromEventUseCase,
  logger: FastifyBaseLogger,
): Promise<void> {
  await broker.consume("notification-service.events", subscribedEvents, async (raw) => {
    const draft = mapEventToNotification(raw);
    if (!draft) return;

    const result = await createNotification.execute(draft);
    logger.info(
      { eventId: draft.eventId, eventType: draft.eventType, userId: draft.userId, result },
      "Notification event consumed",
    );
  });
}
