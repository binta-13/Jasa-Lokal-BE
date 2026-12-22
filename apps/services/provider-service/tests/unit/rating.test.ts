import { describe, expect, it } from "vitest";
import { applyRating } from "../../src/modules/provider/domain/rating";

describe("provider rating", () => {
  it("initializes the average from the first review", () => {
    expect(applyRating({ ratingAvg: 0, ratingCount: 0 }, 4)).toEqual({
      ratingAvg: 4,
      ratingCount: 1,
    });
  });

  it("updates a running average", () => {
    expect(applyRating({ ratingAvg: 5, ratingCount: 1 }, 4)).toEqual({
      ratingAvg: 4.5,
      ratingCount: 2,
    });
  });

  it("rounds to two decimals", () => {
    expect(applyRating({ ratingAvg: 4.33, ratingCount: 3 }, 4)).toEqual({
      ratingAvg: 4.25,
      ratingCount: 4,
    });
  });
});
