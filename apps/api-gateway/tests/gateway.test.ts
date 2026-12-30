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

  it("hides /metrics when no metrics token is configured", async () => {
    const app = buildApp({
      webOrigins: ["http://localhost:3000"],
      rateLimitWindowMs: 60_000,
      rateLimitMax: 10,
      services: [],
    });
    await app.ready();

    const response = await app.inject({ method: "GET", url: "/metrics" });
    expect(response.statusCode).toBe(404);

    await app.close();
  });

  it("protects /metrics with the configured token", async () => {
    const app = buildApp({
      webOrigins: ["http://localhost:3000"],
      rateLimitWindowMs: 60_000,
      rateLimitMax: 10,
      metricsToken: "secret-metrics-token",
      services: [],
    });
    await app.ready();

    const unauthorized = await app.inject({ method: "GET", url: "/metrics" });
    expect(unauthorized.statusCode).toBe(401);
    expect(unauthorized.json()).toMatchObject({ error: { code: "UNAUTHENTICATED" } });

    const wrongToken = await app.inject({
      method: "GET",
      url: "/metrics",
      headers: { authorization: "Bearer wrong" },
    });
    expect(wrongToken.statusCode).toBe(401);

    const response = await app.inject({
      method: "GET",
      url: "/metrics",
      headers: { authorization: "Bearer secret-metrics-token" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/plain");
    expect(response.body).toContain("http_requests_total");

    const viaHeader = await app.inject({
      method: "GET",
      url: "/metrics",
      headers: { "x-metrics-token": "secret-metrics-token" },
    });
    expect(viaHeader.statusCode).toBe(200);

    await app.close();
  });

  it("protects proxied upstream /metrics endpoints", async () => {
    const upstream = Fastify();
    upstream.get("/metrics", async () => "http_requests_total 1\n");
    await upstream.listen({ port: 0, host: "127.0.0.1" });
    const address = upstream.server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    const app = buildApp({
      webOrigins: ["http://localhost:3000"],
      rateLimitWindowMs: 60_000,
      rateLimitMax: 10,
      metricsToken: "secret-metrics-token",
      services: [["catalog", `http://127.0.0.1:${port}`]],
    });
    await app.ready();

    const unauthorized = await app.inject({ method: "GET", url: "/api/v1/catalog/metrics" });
    expect(unauthorized.statusCode).toBe(401);

    const authorized = await app.inject({
      method: "GET",
      url: "/api/v1/catalog/metrics",
      headers: { authorization: "Bearer secret-metrics-token" },
    });
    expect(authorized.statusCode).toBe(200);
    expect(authorized.body).toContain("http_requests_total");

    await app.close();
    await upstream.close();
  });
});
