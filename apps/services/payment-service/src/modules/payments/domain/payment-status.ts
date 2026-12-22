import type { PaymentStatus } from "@jasakita/contracts";

export class InvalidPaymentTransitionError extends Error {
  constructor(
    readonly from: PaymentStatus,
    readonly to: PaymentStatus,
  ) {
    super(`Transisi payment ${from} -> ${to} tidak valid`);
    this.name = "InvalidPaymentTransitionError";
  }
}

const transitions: Record<PaymentStatus, PaymentStatus[]> = {
  PENDING: ["PAID", "FAILED", "EXPIRED"],
  PAID: ["REFUNDED"],
  FAILED: [],
  EXPIRED: [],
  REFUNDED: [],
};

export function assertPaymentTransition(from: PaymentStatus, to: PaymentStatus): void {
  if (!transitions[from].includes(to)) throw new InvalidPaymentTransitionError(from, to);
}
