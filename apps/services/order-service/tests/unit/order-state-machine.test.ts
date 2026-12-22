import { describe, expect, it } from "vitest";
import {
  InvalidOrderTransitionError,
  OrderActorNotAllowedError,
  transitionOrder,
} from "../../src/modules/orders/domain/order-status";

describe("order state machine", () => {
  it("moves pending payment to paid only via payment system event", () => {
    expect(transitionOrder("PENDING_PAYMENT", "PAYMENT_SUCCEEDED", "SYSTEM")).toBe("PAID");
    expect(() => transitionOrder("PENDING_PAYMENT", "PAYMENT_SUCCEEDED", "CUSTOMER")).toThrow(
      OrderActorNotAllowedError,
    );
  });

  it("requires payment before provider accepts", () => {
    expect(() => transitionOrder("PENDING_PAYMENT", "ACCEPT", "PROVIDER")).toThrow(
      InvalidOrderTransitionError,
    );
    expect(transitionOrder("PAID", "ACCEPT", "PROVIDER")).toBe("ACCEPTED");
  });

  it("supports the happy path until reviewed", () => {
    let status = transitionOrder("PAID", "ACCEPT", "PROVIDER");
    status = transitionOrder(status, "START", "PROVIDER");
    status = transitionOrder(status, "COMPLETE", "PROVIDER");
    expect(status).toBe("COMPLETED");
    expect(transitionOrder(status, "REVIEW", "CUSTOMER")).toBe("REVIEWED");
  });

  it("does not allow review before completion", () => {
    expect(() => transitionOrder("IN_PROGRESS", "REVIEW", "CUSTOMER")).toThrow(
      InvalidOrderTransitionError,
    );
  });

  it("allows cancellation by customer, provider, and admin", () => {
    expect(transitionOrder("PAID", "CANCEL", "CUSTOMER")).toBe("CANCELLED");
    expect(transitionOrder("PAID", "CANCEL", "PROVIDER")).toBe("CANCELLED");
    expect(transitionOrder("PAID", "CANCEL", "ADMIN")).toBe("CANCELLED");
  });
});
