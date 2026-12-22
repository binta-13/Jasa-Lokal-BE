import { reviewCreatedEventSchema } from "@jasakita/contracts";
import type { FastifyBaseLogger } from "fastify";
import { Prisma, PrismaClient } from "../../../generated/client";
import type { RabbitBroker } from "@jasakita/service-kit";
import { applyRating } from "../domain/rating";

export async function registerReviewCreatedConsumer(
  broker: RabbitBroker,
  prisma: PrismaClient,
  logger: FastifyBaseLogger,
): Promise<void> {
  await broker.consume("provider-service.review-created", ["review.created.v1"], async (raw) => {
    const event = reviewCreatedEventSchema.parse(raw);

    const result = await prisma.$transaction(async (tx) => {
      const processed = await tx.processedEvent.findUnique({
        where: { eventId: event.eventId },
      });
      if (processed) return "ignored";

      const profile = await tx.providerProfile.findUnique({
        where: { id: event.data.providerId },
      });

      if (profile) {
        const next = applyRating(
          { ratingAvg: Number(profile.ratingAvg), ratingCount: profile.ratingCount },
          event.data.rating,
        );

        await tx.providerProfile.update({
          where: { id: profile.id },
          data: {
            ratingCount: next.ratingCount,
            ratingAvg: new Prisma.Decimal(next.ratingAvg.toFixed(2)),
          },
        });
      }

      await tx.processedEvent.create({
        data: { eventId: event.eventId, eventType: event.eventType },
      });

      return profile ? "processed" : "ignored";
    });

    logger.info(
      { eventId: event.eventId, providerId: event.data.providerId, result },
      "Review created consumed for provider rating",
    );
  });
}
