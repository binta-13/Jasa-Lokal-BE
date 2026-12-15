import { beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";
import { buildApp } from "../src/app";

describe("api-gateway", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("proxies requests and forwards request id + auth header", async () => {
    const upstream = Fastify();
    upstream.get("/services", async (request) => ({
      data: { from: "catalog", requestId: request.headers["x-request-id"] },
      error: null,
      meta: {},
      auth: request.headers.authorization ?? null,
    }));
    await upstream.listen({ port: 0, host: "127.0.0.1" });
    const address = upstream.server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    const app = buildApp({
      webOrigins: ["http://localhost:3000"],
      rateLimitWindowMs: 60_000,
      rateLimitMax: 10,
      services: [["catalog", `http://127.0.0.1:${port}`]],
    });
    await app.ready();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/catalog/services",
      headers: { authorization: "Bearer token-123" },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as { data: { from: string; requestId: string }; auth: string };
    expect(body.data.from).toBe("catalog");
    expect(body.data.requestId).toBeTruthy();
    expect(body.auth).toBe("Bearer token-123");

    await app.close();
    await upstream.close();
  });

  it("returns 503 with CIRCUIT_OPEN after repeated upstream failures", async () => {
    const upstream = Fastify();
    upstream.get("/boom", async (_request, reply) =>
      reply.code(503).send({ error: { code: "E" } }),
    );
    await upstream.listen({ port: 0, host: "127.0.0.1" });
    const address = upstream.server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    const app = buildApp({
      webOrigins: ["http://localhost:3000"],
      rateLimitWindowMs: 60_000,
      rateLimitMax: 100,
      services: [["order", `http://127.0.0.1:${port}`]],
      breaker: { failureThreshold: 1, cooldownMs: 60_000, successThreshold: 1 },
    });
    await app.ready();

    const first = await app.inject({ method: "GET", url: "/api/v1/order/boom" });
    const second = await app.inject({ method: "GET", url: "/api/v1/order/boom" });

    expect(first.statusCode).toBe(503);
    expect(second.statusCode).toBe(503);
    expect(second.json()).toMatchObject({ error: { code: "CIRCUIT_OPEN" } });

    await app.close();
    await upstream.close();
  });

  it("enforces rate limiting", async () => {
    const upstream = Fastify();
    upstream.get("/ping", async () => ({ data: { ok: true }, error: null, meta: {} }));
    await upstream.listen({ port: 0, host: "127.0.0.1" });
    const address = upstream.server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    const app = buildApp({
      webOrigins: ["http://localhost:3000"],
      rateLimitWindowMs: 60_000,
      rateLimitMax: 2,
      services: [["auth", `http://127.0.0.1:${port}`]],
    });
    await app.ready();

    const a = await app.inject({ method: "GET", url: "/api/v1/auth/ping" });
    const b = await app.inject({ method: "GET", url: "/api/v1/auth/ping" });
    const c = await app.inject({ method: "GET", url: "/api/v1/auth/ping" });

    expect(a.statusCode).toBe(200);
    expect(b.statusCode).toBe(200);
    expect(c.statusCode).toBe(429);
    expect(c.json()).toMatchObject({ error: { code: "RATE_LIMITED" } });

    await app.close();
    await upstream.close();
  });

  it("exposes /metrics", async () => {
    const app = buildApp({
      webOrigins: ["http://localhost:3000"],
      rateLimitWindowMs: 60_000,
      rateLimitMax: 10,
      services: [],
    });
    await app.ready();

    const response = await app.inject({ method: "GET", url: "/metrics" });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/plain");
    expect(response.body).toContain("http_requests_total");

    await app.close();
  });
});
