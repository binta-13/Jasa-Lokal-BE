import { describe, expect, it } from "vitest";
import {
  InvalidPaymentTransitionError,
  assertPaymentTransition,
} from "../../src/modules/payments/domain/payment-status";
import { signWebhookPayload, verifyWebhookSignature } from "../../src/shared/signature";

describe("payment domain", () => {
  it("allows only valid payment transitions", () => {
    expect(() => assertPaymentTransition("PENDING", "PAID")).not.toThrow();
    expect(() => assertPaymentTransition("PAID", "REFUNDED")).not.toThrow();
    expect(() => assertPaymentTransition("REFUNDED", "PAID")).toThrow(
      InvalidPaymentTransitionError,
    );
  });

  it("verifies webhook HMAC signatures", () => {
    const body = JSON.stringify({ eventId: "abc" });
    const secret = "local-webhook-secret";
    const signature = signWebhookPayload(body, secret);

    expect(verifyWebhookSignature(body, signature, secret)).toBe(true);
    expect(verifyWebhookSignature(body, "00", secret)).toBe(false);
    expect(verifyWebhookSignature(`${body} `, signature, secret)).toBe(false);
  });
});
