import { randomUUID } from "node:crypto";
import type { PaymentSnapshot, PaymentStatus } from "@jasakita/contracts";
import { assertPaymentTransition } from "./payment-status";

export type PaymentProps = {
  id: string;
  orderId: string;
  customerId: string | null;
  provider: string;
  externalRef: string | null;
  amount: number;
  currency: string;
  status: PaymentStatus;
  idempotencyKey: string | null;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type CreatePaymentProps = {
  orderId: string;
  customerId?: string | null;
  provider: string;
  amount: number;
  currency?: string;
  idempotencyKey?: string | null;
  metadata?: Record<string, unknown>;
};

export class Payment {
  private constructor(
    private readonly props: PaymentProps,
    readonly metadata?: Record<string, unknown>,
  ) {}

  static create(input: CreatePaymentProps): Payment {
    const now = new Date();
    return new Payment(
      {
        id: randomUUID(),
        orderId: input.orderId,
        customerId: input.customerId ?? null,
        provider: input.provider,
        externalRef: `${input.provider}_${randomUUID()}`,
        amount: input.amount,
        currency: input.currency ?? "IDR",
        status: "PENDING",
        idempotencyKey: input.idempotencyKey ?? null,
        paidAt: null,
        createdAt: now,
        updatedAt: now,
      },
      input.metadata,
    );
  }

  static fromPersistence(props: PaymentProps, metadata?: Record<string, unknown>): Payment {
    return new Payment({ ...props }, metadata);
  }

  get id() {
    return this.props.id;
  }
  get orderId() {
    return this.props.orderId;
  }
  get customerId() {
    return this.props.customerId;
  }
  get provider() {
    return this.props.provider;
  }
  get externalRef() {
    return this.props.externalRef;
  }
  get amount() {
    return this.props.amount;
  }
  get currency() {
    return this.props.currency;
  }
  get status() {
    return this.props.status;
  }
  get idempotencyKey() {
    return this.props.idempotencyKey;
  }
  get paidAt() {
    return this.props.paidAt;
  }
  get createdAt() {
    return this.props.createdAt;
  }
  get updatedAt() {
    return this.props.updatedAt;
  }

  attachExternalRef(externalRef: string | undefined | null): void {
    if (externalRef) {
      this.props.externalRef = externalRef;
      this.props.updatedAt = new Date();
    }
  }

  transitionTo(next: PaymentStatus): { from: PaymentStatus; to: PaymentStatus } {
    const from = this.props.status;
    assertPaymentTransition(from, next);
    this.props.status = next;
    this.props.updatedAt = new Date();
    if (next === "PAID") this.props.paidAt = this.props.updatedAt;
    return { from, to: next };
  }

  toSnapshot(): PaymentSnapshot {
    return {
      paymentId: this.props.id,
      orderId: this.props.orderId,
      provider: this.props.provider,
      externalRef: this.props.externalRef,
      amount: this.props.amount,
      currency: this.props.currency,
      status: this.props.status,
      paidAt: this.props.paidAt?.toISOString() ?? null,
      createdAt: this.props.createdAt.toISOString(),
      updatedAt: this.props.updatedAt.toISOString(),
    };
  }
}
