import type { AuthContext } from "@jasakita/service-kit";
import { ReviewForbiddenError, ReviewNotFoundError } from "../domain/review.errors";
import type { ReviewRepository } from "./review.repository";

export class GetReviewUseCase {
  constructor(private readonly reviews: ReviewRepository) {}

  async byId(reviewId: string) {
    const review = await this.reviews.findById(reviewId);
    if (!review) throw new ReviewNotFoundError(reviewId);
    return review.toSnapshot();
  }

  async byOrderId(orderId: string, context: AuthContext) {
    const review = await this.reviews.findByOrderId(orderId);
    if (!review) throw new ReviewNotFoundError(orderId);
    if (context.role !== "ADMIN" && review.customerId !== context.userId) {
      throw new ReviewForbiddenError();
    }
    return review.toSnapshot();
  }
}
