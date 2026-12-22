import { describe, expect, it } from "vitest";
import type { AuthContext } from "@jasakita/service-kit";
import type {
  EligibilityInput,
  OutboxEventInput,
  ReviewEligibility,
  ReviewRepository,
} from "../../src/modules/reviews/application/review.repository";
import { CreateReviewUseCase } from "../../src/modules/reviews/application/create-review.usecase";
import {
  ReviewForbiddenError,
  ReviewNotEligibleError,
} from "../../src/modules/reviews/domain/review.errors";
import type { Review } from "../../src/modules/reviews/domain/review.entity";

const customerId = "22222222-2222-4222-8222-222222222222";
const providerId = "33333333-3333-4333-8333-333333333333";
const orderId = "11111111-1111-4111-8111-111111111111";

const context: AuthContext = {
  userId: customerId,
  role: "USER",
  authorization: "Bearer token",
};

class FakeReviewRepository implements ReviewRepository {
  created: Review[] = [];
  outbox: OutboxEventInput[] = [];

  constructor(private readonly eligibility: ReviewEligibility | null) {}

  async registerEligibility(_input: EligibilityInput) {
    return "processed" as const;
  }

  async findEligibility() {
    return this.eligibility;
  }

  async create(review: Review, outbox: OutboxEventInput[]) {
    this.created.push(review);
    this.outbox.push(...outbox);
  }

  async findById() {
    return null;
  }

  async findByOrderId() {
    return null;
  }

  async listByProvider() {
    return { items: [], total: 0 };
  }
}

describe("create review use case", () => {
  it("rejects review before the order is completed", async () => {
    const useCase = new CreateReviewUseCase(new FakeReviewRepository(null));
    await expect(useCase.execute({ orderId, rating: 5 }, context)).rejects.toBeInstanceOf(
      ReviewNotEligibleError,
    );
  });

  it("rejects review from a different customer", async () => {
    const useCase = new CreateReviewUseCase(
      new FakeReviewRepository({ orderId, customerId: "other", providerId }),
    );
    await expect(useCase.execute({ orderId, rating: 5 }, context)).rejects.toBeInstanceOf(
      ReviewForbiddenError,
    );
  });

  it("creates the review and an outbox event for an eligible order", async () => {
    const repository = new FakeReviewRepository({ orderId, customerId, providerId });
    const useCase = new CreateReviewUseCase(repository);

    const snapshot = await useCase.execute({ orderId, rating: 5, comment: " Mantap " }, context);

    expect(snapshot.rating).toBe(5);
    expect(snapshot.comment).toBe("Mantap");
    expect(repository.created).toHaveLength(1);
    expect(repository.outbox).toHaveLength(1);
    expect(repository.outbox[0]?.eventType).toBe("review.created.v1");
    expect(repository.outbox[0]?.payload).toMatchObject({
      eventType: "review.created.v1",
      data: { orderId, providerId, customerId, rating: 5 },
    });
  });
});
