import type { OrderCompletedEvent } from "@jasakita/contracts";
import type { ReviewRepository } from "../application/review.repository";

export class RegisterOrderCompletedUseCase {
  constructor(private readonly reviews: ReviewRepository) {}

  async execute(event: OrderCompletedEvent) {
    return this.reviews.registerEligibility({
      eventId: event.eventId,
      eventType: event.eventType,
      orderId: event.data.orderId,
      customerId: event.data.customerId,
      providerId: event.data.providerId,
      completedAt: new Date(event.data.completedAt),
    });
  }
}
