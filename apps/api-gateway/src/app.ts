import Fastify, { type FastifyRequest } from "fastify";
import { CircuitBreaker } from "@jasakita/service-kit";
import {
  createMetrics,
  createRequestId,
  loggerOptions,
  recordCircuitState,
  registerMetrics,
} from "@jasakita/observability";
import { registerServiceProxy } from "./proxy";

export type GatewayService = readonly [name: string, upstream: string];

export type GatewayConfig = {
  /** Browser origins allowed to call the gateway. */
  webOrigins: string[];
  /** Trust reverse proxy headers (set true only behind a known proxy like Caddy). */
  trustProxy?: boolean;
  /** Rate-limit window in milliseconds. */
  rateLimitWindowMs: number;
  /** Maximum requests per client per window. */
  rateLimitMax: number;
  /** Stricter limit for auth endpoints (login/register/refresh). */
  authRateLimitWindowMs?: number;
  authRateLimitMax?: number;
  /** Optional token required to read /metrics. */
  metricsToken?: string;
  /** Upstream service name and base URL pairs. */
  services: readonly GatewayService[];
  /** Timeout applied to proxied requests. Defaults to 5s. */
  requestTimeoutMs?: number;
  /** Circuit-breaker tuning for upstream services. */
  breaker?: {
    failureThreshold?: number;
    successThreshold?: number;
    cooldownMs?: number;
  };
};

type Bucket = { count: number; resetAt: number };

function clientKey(request: FastifyRequest) {
  return request.ip || "unknown";
}

function isAuthSensitive(url: string) {
  return /^\/api\/v1\/auth\/(login|register|refresh)(\?|$)/.test(url);
}

/**
 * Builds the API gateway without binding a port. Keeping construction and
 * listening separate lets integration tests inject requests with
 * `app.inject()` while production entrypoints call `listen()`.
 *
 * The gateway contains no business logic: it authenticates nothing, forwards
 * the caller's bearer token untouched, and only handles CORS, rate limiting,
 * request correlation and transport-level resilience.
 */
export function buildApp(config: GatewayConfig) {
  const app = Fastify({
    logger: loggerOptions,
    requestIdHeader: "x-request-id",
    genReqId: createRequestId,
    bodyLimit: 1_048_576,
    trustProxy: config.trustProxy ?? false,
  });

  const metrics = createMetrics({ serviceName: "api-gateway" });
  registerMetrics(app, metrics);

  // Protect gateway and proxied upstream /metrics endpoints from public access.
  app.addHook("onRequest", async (request, reply) => {
    const path = request.url.split("?")[0];
    const isMetrics = path === "/metrics" || /^\/api\/v1\/[^/]+\/metrics$/.test(path);
    if (isMetrics) {
      const token = config.metricsToken?.trim();
      if (!token) {
        return reply.code(404).send({
          data: null,
          error: { code: "NOT_FOUND", message: "Not found" },
          meta: { requestId: request.id },
        });
      }
      const header = request.headers.authorization;
      const presented = header?.startsWith("Bearer ")
        ? header.slice(7)
        : (request.headers["x-metrics-token"] as string | undefined);
      if (presented !== token) {
        return reply.code(401).send({
          data: null,
          error: { code: "UNAUTHENTICATED", message: "Unauthorized" },
          meta: { requestId: request.id },
        });
      }
    }
  });

  // Preserve the raw JSON body so downstream webhook consumers can verify HMAC
  // signatures over the exact bytes the client signed.
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (request, body, done) => {
    (request as FastifyRequest & { rawBody?: Buffer }).rawBody = body as Buffer;
    try {
      done(null, JSON.parse((body as Buffer).toString("utf8")));
    } catch (error) {
      done(error as Error, undefined);
    }
  });

  const buckets = new Map<string, Bucket>();
  const authBuckets = new Map<string, Bucket>();

  app.addHook("onRequest", async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && config.webOrigins.includes(origin)) {
      reply.header("access-control-allow-origin", origin);
      reply.header("vary", "origin");
      reply.header("access-control-allow-credentials", "true");
    }

    reply.header("access-control-allow-methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
    reply.header(
      "access-control-allow-headers",
      "authorization,content-type,x-request-id,x-payment-signature,x-metrics-token",
    );
    reply.header("access-control-max-age", "600");
    reply.header("x-content-type-options", "nosniff");
    reply.header("x-frame-options", "DENY");
    reply.header("referrer-policy", "no-referrer");
    reply.header("permissions-policy", "geolocation=(), microphone=(), camera=()");

    if (request.method === "OPTIONS") {
      return reply.code(204).send();
    }

    if (!request.url.startsWith("/api/v1/")) return;

    const now = Date.now();
    const key = clientKey(request);

    // Stricter limit for auth-sensitive endpoints to slow credential stuffing.
    if (isAuthSensitive(request.url)) {
      const windowMs = config.authRateLimitWindowMs ?? config.rateLimitWindowMs;
      const max = config.authRateLimitMax ?? Math.min(config.rateLimitMax, 20);
      const bucket = authBuckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        authBuckets.set(key, { count: 1, resetAt: now + windowMs });
      } else if (bucket.count >= max) {
        reply.header("retry-after", String(Math.ceil((bucket.resetAt - now) / 1000)));
        return reply.code(429).send({
          data: null,
          error: { code: "RATE_LIMITED", message: "Terlalu banyak percobaan, coba lagi nanti" },
          meta: { requestId: request.id },
        });
      } else {
        bucket.count += 1;
      }
    }

    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + config.rateLimitWindowMs });
      reply.header("x-ratelimit-limit", String(config.rateLimitMax));
      reply.header("x-ratelimit-remaining", String(config.rateLimitMax - 1));
      return;
    }

    if (bucket.count >= config.rateLimitMax) {
      reply.header("retry-after", String(Math.ceil((bucket.resetAt - now) / 1000)));
      return reply.code(429).send({
        data: null,
        error: { code: "RATE_LIMITED", message: "Terlalu banyak request" },
        meta: { requestId: request.id },
      });
    }

    bucket.count += 1;
    reply.header("x-ratelimit-limit", String(config.rateLimitMax));
    reply.header("x-ratelimit-remaining", String(config.rateLimitMax - bucket.count));
  });

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
    for (const [key, bucket] of authBuckets) {
      if (bucket.resetAt <= now) authBuckets.delete(key);
    }
  }, config.rateLimitWindowMs);
  cleanup.unref();
  app.addHook("onClose", async () => clearInterval(cleanup));

  for (const [prefix, upstream] of config.services) {
    const breaker = new CircuitBreaker({
      name: `${prefix}-service`,
      failureThreshold: config.breaker?.failureThreshold,
      successThreshold: config.breaker?.successThreshold,
      cooldownMs: config.breaker?.cooldownMs,
      onStateChange: (name, state) => recordCircuitState(metrics, name, state),
    });
    recordCircuitState(metrics, breaker.name, breaker.currentState);
    registerServiceProxy(app, {
      prefix,
      upstream,
      timeoutMs: config.requestTimeoutMs,
      breaker,
    });
  }

  app.get("/health", async () => ({
    data: { status: "ok", service: "api-gateway" },
    error: null,
    meta: {},
  }));

  app.get("/ready", async (_request, reply) => {
    const results = await Promise.all(
      config.services.map(async ([name, upstream]) => {
        try {
          const response = await fetch(`${upstream}/ready`, {
            signal: AbortSignal.timeout(1500),
          });
          return { name, ready: response.ok };
        } catch {
          return { name, ready: false };
        }
      }),
    );

    const ready = results.filter((result) => result.ready).map((result) => result.name);
    const unavailable = results.filter((result) => !result.ready).map((result) => result.name);

    return reply.code(unavailable.length === config.services.length ? 503 : 200).send({
      data: { status: unavailable.length ? "degraded" : "ready", ready, unavailable },
      error: null,
      meta: {},
    });
  });

  app.setNotFoundHandler((request, reply) => {
    return reply.code(404).send({
      data: null,
      error: {
        code: "NOT_FOUND",
        message: `Route ${request.method} ${request.url} tidak ditemukan`,
      },
      meta: { requestId: request.id },
    });
  });

  return app;
}
