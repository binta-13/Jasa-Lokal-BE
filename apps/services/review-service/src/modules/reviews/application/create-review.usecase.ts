import type { AuthContext } from "@jasakita/service-kit";
import { createEventEnvelope } from "@jasakita/service-kit";
import { Review } from "../domain/review.entity";
import {
  ReviewAlreadyExistsError,
  ReviewForbiddenError,
  ReviewNotEligibleError,
} from "../domain/review.errors";
import type { OutboxEventInput, ReviewRepository } from "./review.repository";

export class CreateReviewUseCase {
  constructor(private readonly reviews: ReviewRepository) {}

  async execute(
    input: { orderId: string; rating: number; comment?: string },
    context: AuthContext,
  ) {
    const eligibility = await this.reviews.findEligibility(input.orderId);
    if (!eligibility) throw new ReviewNotEligibleError(input.orderId);
    if (eligibility.customerId !== context.userId) throw new ReviewForbiddenError();

    const review = Review.create({
      orderId: eligibility.orderId,
      customerId: eligibility.customerId,
      providerId: eligibility.providerId,
      rating: input.rating,
      comment: input.comment,
    });

    const event = createEventEnvelope({
      eventType: "review.created.v1",
      producer: "review-service",
      data: {
        reviewId: review.id,
        orderId: review.orderId,
        providerId: review.providerId,
        customerId: review.customerId,
        rating: review.rating,
        ...(review.comment ? { comment: review.comment } : {}),
        createdAt: review.createdAt.toISOString(),
      },
    });

    const outbox: OutboxEventInput[] = [{ eventType: event.eventType, payload: event }];

    try {
      await this.reviews.create(review, outbox);
    } catch (error) {
      if (error instanceof ReviewAlreadyExistsError) throw error;
      throw error;
    }

    return review.toSnapshot();
  }
}
