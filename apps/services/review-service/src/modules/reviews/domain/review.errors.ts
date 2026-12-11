export class ReviewNotFoundError extends Error {
  constructor(readonly reviewId: string) {
    super(`Review ${reviewId} tidak ditemukan`);
    this.name = "ReviewNotFoundError";
  }
}

export class ReviewForbiddenError extends Error {
  constructor(message = "Tidak berhak mengakses review ini") {
    super(message);
    this.name = "ReviewForbiddenError";
  }
}

export class ReviewNotEligibleError extends Error {
  constructor(orderId: string) {
    super(`Order ${orderId} belum selesai sehingga belum dapat direview`);
    this.name = "ReviewNotEligibleError";
  }
}

export class ReviewAlreadyExistsError extends Error {
  constructor(orderId: string) {
    super(`Order ${orderId} sudah memiliki review`);
    this.name = "ReviewAlreadyExistsError";
  }
}
