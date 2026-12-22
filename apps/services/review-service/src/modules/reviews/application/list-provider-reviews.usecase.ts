import type { ReviewRepository } from "./review.repository";

export class ListProviderReviewsUseCase {
  constructor(private readonly reviews: ReviewRepository) {}

  async execute(providerId: string, page: number, pageSize: number) {
    const result = await this.reviews.listByProvider(providerId, page, pageSize);
    return {
      items: result.items.map((review) => review.toSnapshot()),
      total: result.total,
      page,
      pageSize,
    };
  }
}
