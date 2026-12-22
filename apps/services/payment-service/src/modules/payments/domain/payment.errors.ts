export class PaymentNotFoundError extends Error {
  constructor(readonly paymentId: string) {
    super(`Payment ${paymentId} tidak ditemukan`);
    this.name = "PaymentNotFoundError";
  }
}

export class PaymentForbiddenError extends Error {
  constructor(message = "Tidak berhak mengakses pembayaran ini") {
    super(message);
    this.name = "PaymentForbiddenError";
  }
}

export class PaymentConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentConflictError";
  }
}

export class InvalidWebhookSignatureError extends Error {
  constructor() {
    super("Signature webhook tidak valid");
    this.name = "InvalidWebhookSignatureError";
  }
}
