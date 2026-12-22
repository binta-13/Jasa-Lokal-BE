import { describe, expect, it } from "vitest";
import { CircuitBreaker, CircuitOpenError } from "../../src/circuit-breaker";

describe("CircuitBreaker", () => {
  it("opens after the configured failure threshold", () => {
    let now = 0;
    const breaker = new CircuitBreaker({
      name: "svc",
      failureThreshold: 2,
      cooldownMs: 1000,
      now: () => now,
    });

    expect(breaker.tryAcquire()).toEqual({ allowed: true });
    breaker.recordFailure();
    expect(breaker.currentState).toBe("closed");

    breaker.recordFailure();
    expect(breaker.currentState).toBe("open");
    expect(breaker.tryAcquire()).toEqual({ allowed: false, retryAfterMs: 1000 });

    now = 1000;
    expect(breaker.tryAcquire()).toEqual({ allowed: true });
    expect(breaker.currentState).toBe("half-open");
  });

  it("closes after enough successful probes", async () => {
    let now = 0;
    const breaker = new CircuitBreaker({
      name: "svc",
      failureThreshold: 1,
      successThreshold: 2,
      cooldownMs: 500,
      now: () => now,
    });

    breaker.recordFailure();
    now = 500;
    expect(breaker.tryAcquire()).toEqual({ allowed: true });
    breaker.recordSuccess();
    expect(breaker.currentState).toBe("half-open");
    breaker.recordSuccess();
    expect(breaker.currentState).toBe("closed");
  });

  it("re-opens when a half-open probe fails", () => {
    let now = 0;
    const breaker = new CircuitBreaker({
      name: "svc",
      failureThreshold: 1,
      successThreshold: 2,
      cooldownMs: 500,
      now: () => now,
    });

    breaker.recordFailure();
    now = 500;
    breaker.tryAcquire();
    breaker.recordFailure();
    expect(breaker.currentState).toBe("open");
    expect(breaker.tryAcquire()).toEqual({ allowed: false, retryAfterMs: 500 });
  });

  it("execute() maps an open circuit to CircuitOpenError", async () => {
    const breaker = new CircuitBreaker({ name: "svc", failureThreshold: 1, cooldownMs: 60_000 });
    breaker.recordFailure();

    await expect(breaker.execute(async () => "ok")).rejects.toBeInstanceOf(CircuitOpenError);
  });

  it("execute() records failures only when predicate matches", async () => {
    const breaker = new CircuitBreaker({ name: "svc", failureThreshold: 1, cooldownMs: 60_000 });
    const isFailure = (error: unknown) => (error as { retryable?: boolean }).retryable === true;

    await expect(
      breaker.execute(async () => {
        throw { retryable: false };
      }, isFailure),
    ).rejects.toEqual({ retryable: false });
    expect(breaker.currentState).toBe("closed");

    await expect(
      breaker.execute(async () => {
        throw { retryable: true };
      }, isFailure),
    ).rejects.toEqual({ retryable: true });
    expect(breaker.currentState).toBe("open");
  });
});
