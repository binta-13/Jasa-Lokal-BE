export type RatingState = {
  ratingAvg: number;
  ratingCount: number;
};

/**
 * Menambahkan satu rating baru ke rata-rata yang sudah ada. Dipakai untuk
 * membangun read model search dari `review.created.v1` secara idempotent.
 */
export function applyRating(current: RatingState, rating: number): RatingState {
  const ratingCount = current.ratingCount + 1;
  const ratingAvg = (current.ratingAvg * current.ratingCount + rating) / ratingCount;
  return {
    ratingAvg: Number(ratingAvg.toFixed(2)),
    ratingCount,
  };
}
