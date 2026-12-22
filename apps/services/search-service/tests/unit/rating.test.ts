import { describe, expect, it } from "vitest";
import { applyRating } from "../../src/modules/search/domain/rating";

describe("search rating read model", () => {
  it("computes a running average for the first review", () => {
    expect(applyRating({ ratingAvg: 0, ratingCount: 0 }, 5)).toEqual({
      ratingAvg: 5,
      ratingCount: 1,
    });
  });

  it("keeps the average stable for repeated ratings", () => {
    expect(applyRating({ ratingAvg: 4, ratingCount: 2 }, 5)).toEqual({
      ratingAvg: 4.33,
      ratingCount: 3,
    });
  });

  it("rounds to two decimals", () => {
    expect(applyRating({ ratingAvg: 4.33, ratingCount: 3 }, 4)).toEqual({
      ratingAvg: 4.25,
      ratingCount: 4,
    });
  });
});
