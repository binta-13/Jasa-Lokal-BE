import { describe, expect, it } from "vitest";
import { InvalidRatingError, Review } from "../../src/modules/reviews/domain/review.entity";

const base = {
  orderId: "11111111-1111-4111-8111-111111111111",
  customerId: "22222222-2222-4222-8222-222222222222",
  providerId: "33333333-3333-4333-8333-333333333333",
};

describe("review entity", () => {
  it("creates a review with trimmed comment", () => {
    const review = Review.create({ ...base, rating: 5, comment: "  Mantap  " });
    expect(review.rating).toBe(5);
    expect(review.comment).toBe("Mantap");
    expect(review.toSnapshot().orderId).toBe(base.orderId);
  });

  it("rejects rating outside 1..5", () => {
    expect(() => Review.create({ ...base, rating: 0 })).toThrow(InvalidRatingError);
    expect(() => Review.create({ ...base, rating: 6 })).toThrow(InvalidRatingError);
    expect(() => Review.create({ ...base, rating: 4.5 })).toThrow(InvalidRatingError);
  });

  it("stores empty comment as null", () => {
    const review = Review.create({ ...base, rating: 4, comment: "   " });
    expect(review.comment).toBeNull();
  });
});
