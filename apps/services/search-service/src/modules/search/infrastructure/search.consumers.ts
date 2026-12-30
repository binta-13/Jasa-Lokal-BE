import {
  catalogServiceUpdatedEventSchema,
  providerProfileApprovedEventSchema,
  providerProfileRejectedEventSchema,
  providerProfileUpdatedEventSchema,
  reviewCreatedEventSchema,
} from "@jasakita/contracts";
import type { FastifyBaseLogger } from "fastify";
import type { RabbitBroker } from "@jasakita/service-kit";
import type { SearchRepository } from "../application/search.repository";

export async function registerSearchConsumers(
  broker: RabbitBroker,
  search: SearchRepository,
  logger: FastifyBaseLogger,
): Promise<void> {
  await broker.consume(
    "search-service.catalog-updated",
    ["catalog.service-updated.v1"],
    async (raw) => {
      const event = catalogServiceUpdatedEventSchema.parse(raw);
      const result = await search.indexService(event);
      logger.info(
        { eventId: event.eventId, serviceId: event.data.serviceId, result },
        "Catalog event indexed",
      );
    },
  );

  await broker.consume(
    "search-service.provider-approved",
    ["provider.profile-approved.v1"],
    async (raw) => {
      const event = providerProfileApprovedEventSchema.parse(raw);
      const result = await search.indexProvider(event);
      logger.info(
        { eventId: event.eventId, providerId: event.data.providerId, result },
        "Provider event indexed",
      );
    },
  );

  await broker.consume(
    "search-service.provider-rejected",
    ["provider.profile-rejected.v1"],
    async (raw) => {
      const event = providerProfileRejectedEventSchema.parse(raw);
      const result = await search.markProviderRejected(event);
      logger.info(
        { eventId: event.eventId, providerId: event.data.providerId, result },
        "Provider rejection indexed",
      );
    },
  );

  await broker.consume(
    "search-service.provider-updated",
    ["provider.profile-updated.v1"],
    async (raw) => {
      const event = providerProfileUpdatedEventSchema.parse(raw);
      const result = await search.updateProviderProfile(event);
      logger.info(
        { eventId: event.eventId, providerId: event.data.providerId, result },
        "Provider profile update indexed",
      );
    },
  );

  await broker.consume("search-service.review-created", ["review.created.v1"], async (raw) => {
    const event = reviewCreatedEventSchema.parse(raw);
    const result = await search.applyReview(event);
    logger.info(
      { eventId: event.eventId, providerId: event.data.providerId, result },
      "Review indexed",
    );
  });
}
