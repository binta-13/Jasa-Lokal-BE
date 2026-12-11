import type { OrderEvent, OrderStatus } from "./order-status";

export class OrderNotFoundError extends Error {
  constructor(readonly orderId: string) {
    super(`Order ${orderId} tidak ditemukan`);
    this.name = "OrderNotFoundError";
  }
}

export class OrderForbiddenError extends Error {
  constructor(message = "Tidak berhak mengakses order ini") {
    super(message);
    this.name = "OrderForbiddenError";
  }
}

export class OrderConflictError extends Error {
  constructor(
    readonly orderId: string,
    readonly expectedStatus: OrderStatus,
  ) {
    super(`Order ${orderId} sudah berubah dari status ${expectedStatus}`);
    this.name = "OrderConflictError";
  }
}

export class OrderTransitionError extends Error {
  constructor(
    readonly event: OrderEvent,
    message: string,
  ) {
    super(message);
    this.name = "OrderTransitionError";
  }
}
