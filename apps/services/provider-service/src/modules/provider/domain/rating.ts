export type RatingState = {
  ratingAvg: number;
  ratingCount: number;
};

/**
 * Menambahkan satu rating baru ke rata-rata provider. Dipakai consumer
 * `review.created.v1`; idempotensi dijaga oleh ProcessedEvent di repository.
 */
export function applyRating(current: RatingState, rating: number): RatingState {
  const ratingCount = current.ratingCount + 1;
  const ratingAvg = (current.ratingAvg * current.ratingCount + rating) / ratingCount;
  return {
    ratingAvg: Number(ratingAvg.toFixed(2)),
    ratingCount,
  };
}
