export const ORDER_STATUS = {
  PENDING: "PENDING",
  ACCEPTED: "ACCEPTED",
  PAID: "PAID",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  REVIEWED: "REVIEWED",
  REJECTED: "REJECTED",
  CANCELLED: "CANCELLED",
  EXPIRED: "EXPIRED",
} as const;

export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];
export type OrderEvent = "ACCEPT" | "REJECT" | "PAY" | "START" | "COMPLETE" | "REVIEW" | "CANCEL" | "EXPIRE";
export type OrderActor = "CUSTOMER" | "PROVIDER" | "SYSTEM";

const transitions: Record<OrderStatus, Partial<Record<OrderEvent, OrderStatus>>> = {
  PENDING: { ACCEPT: "ACCEPTED", REJECT: "REJECTED", CANCEL: "CANCELLED", EXPIRE: "EXPIRED" },
  ACCEPTED: { PAY: "PAID", CANCEL: "CANCELLED" },
  PAID: { START: "IN_PROGRESS", CANCEL: "CANCELLED" },
  IN_PROGRESS: { COMPLETE: "COMPLETED", CANCEL: "CANCELLED" },
  COMPLETED: { REVIEW: "REVIEWED" },
  REVIEWED: {},
  REJECTED: {},
  CANCELLED: {},
  EXPIRED: {},
};

const actorRules: Record<OrderEvent, OrderActor[]> = {
  ACCEPT: ["PROVIDER"], REJECT: ["PROVIDER"], START: ["PROVIDER"], COMPLETE: ["PROVIDER"],
  PAY: ["CUSTOMER"], REVIEW: ["CUSTOMER"], CANCEL: ["CUSTOMER", "PROVIDER"], EXPIRE: ["SYSTEM"],
};

export function transitionOrder(status: OrderStatus, event: OrderEvent, actor: OrderActor): OrderStatus {
  if (!actorRules[event].includes(actor)) throw new Error(`Actor ${actor} tidak boleh menjalankan event ${event}`);
  const nextStatus = transitions[status][event];
  if (!nextStatus) throw new Error(`Transisi ${status} -> ${event} tidak valid`);
  return nextStatus;
}

export function canTransition(status: OrderStatus, event: OrderEvent, actor: OrderActor): boolean {
  try { transitionOrder(status, event, actor); return true; } catch { return false; }
}
