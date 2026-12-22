import { afterEach, describe, expect, it, vi } from "vitest";
import { CircuitBreaker } from "../../src/circuit-breaker";
import { fetchJson, UpstreamError } from "../../src/http-client";

describe("fetchJson", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns parsed JSON on success", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: { ok: true } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(fetchJson<{ data: { ok: boolean } }>("http://svc/test")).resolves.toEqual({
      data: { ok: true },
    });
  });

  it("retries idempotent GET on 5xx then succeeds", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: "E", message: "boom" } }), { status: 500 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { ok: true } }), { status: 200 }));

    const result = await fetchJson<{ data: { ok: boolean } }>("http://svc/test", { retries: 1 });
    expect(result.data.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("opens the breaker when upstream keeps failing", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "E", message: "boom" } }), { status: 503 }),
    );
    const breaker = new CircuitBreaker({ name: "svc", failureThreshold: 1, cooldownMs: 60_000 });

    await expect(fetchJson("http://svc/test", { retries: 0, breaker })).rejects.toMatchObject({
      status: 503,
      code: "E",
    });

    await expect(fetchJson("http://svc/test", { retries: 0, breaker })).rejects.toMatchObject({
      status: 503,
      code: "CIRCUIT_OPEN",
    });
  });

  it("does not count 4xx as breaker failure", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "NOT_FOUND", message: "no" } }), {
        status: 404,
      }),
    );
    const breaker = new CircuitBreaker({ name: "svc", failureThreshold: 1, cooldownMs: 60_000 });

    await expect(fetchJson("http://svc/test", { breaker })).rejects.toBeInstanceOf(UpstreamError);
    expect(breaker.currentState).toBe("closed");
  });
});
