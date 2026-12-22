import type { OrderActor, OrderEvent, OrderStatus } from "@jasakita/contracts";

export const ORDER_STATUS = {
  PENDING_PAYMENT: "PENDING_PAYMENT",
  PAID: "PAID",
  ACCEPTED: "ACCEPTED",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  REVIEWED: "REVIEWED",
  REJECTED: "REJECTED",
  CANCELLED: "CANCELLED",
  EXPIRED: "EXPIRED",
} as const satisfies Record<OrderStatus, OrderStatus>;

export type { OrderActor, OrderEvent, OrderStatus };

const transitions: Record<OrderStatus, Partial<Record<OrderEvent, OrderStatus>>> = {
  PENDING_PAYMENT: {
    PAYMENT_SUCCEEDED: "PAID",
    PAYMENT_FAILED: "CANCELLED",
    CANCEL: "CANCELLED",
    EXPIRE: "EXPIRED",
  },
  PAID: {
    ACCEPT: "ACCEPTED",
    REJECT: "REJECTED",
    CANCEL: "CANCELLED",
  },
  ACCEPTED: {
    START: "IN_PROGRESS",
    CANCEL: "CANCELLED",
  },
  IN_PROGRESS: {
    COMPLETE: "COMPLETED",
    CANCEL: "CANCELLED",
  },
  COMPLETED: {
    REVIEW: "REVIEWED",
  },
  REVIEWED: {},
  REJECTED: {},
  CANCELLED: {},
  EXPIRED: {},
};

const actorRules: Record<OrderEvent, OrderActor[]> = {
  PAYMENT_SUCCEEDED: ["SYSTEM"],
  PAYMENT_FAILED: ["SYSTEM"],
  ACCEPT: ["PROVIDER"],
  REJECT: ["PROVIDER"],
  START: ["PROVIDER"],
  COMPLETE: ["PROVIDER"],
  REVIEW: ["CUSTOMER"],
  CANCEL: ["CUSTOMER", "PROVIDER", "ADMIN"],
  EXPIRE: ["SYSTEM"],
};

export class InvalidOrderTransitionError extends Error {
  constructor(
    readonly status: OrderStatus,
    readonly event: OrderEvent,
    message?: string,
  ) {
    super(message ?? `Transisi ${status} -> ${event} tidak valid`);
    this.name = "InvalidOrderTransitionError";
  }
}

export class OrderActorNotAllowedError extends Error {
  constructor(actor: OrderActor, event: OrderEvent) {
    super(`Actor ${actor} tidak boleh menjalankan event ${event}`);
    this.name = "OrderActorNotAllowedError";
  }
}

export function transitionOrder(
  status: OrderStatus,
  event: OrderEvent,
  actor: OrderActor,
): OrderStatus {
  if (!actorRules[event].includes(actor)) {
    throw new OrderActorNotAllowedError(actor, event);
  }

  const nextStatus = transitions[status][event];
  if (!nextStatus) throw new InvalidOrderTransitionError(status, event);
  return nextStatus;
}
