import "./env";
import Fastify, { type FastifyRequest } from "fastify";
import { createRequestId, loggerOptions } from "@jasakita/observability";
import { env } from "./env";
import { registerServiceProxy } from "./proxy";

const app = Fastify({
  logger: loggerOptions,
  requestIdHeader: "x-request-id",
  genReqId: createRequestId,
  bodyLimit: 1_048_576,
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

const webOrigins = (env.WEB_ORIGIN ?? env.CORS_ORIGIN ?? "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const rateLimitWindowMs = env.RATE_LIMIT_WINDOW_MS;
const rateLimitMax = env.RATE_LIMIT_MAX;
const port = env.PORT;

const services = [
  ["auth", env.AUTH_SERVICE_URL],
  ["provider", env.PROVIDER_SERVICE_URL],
  ["catalog", env.CATALOG_SERVICE_URL],
  ["order", env.ORDER_SERVICE_URL],
  ["payment", env.PAYMENT_SERVICE_URL],
  ["search", env.SEARCH_SERVICE_URL],
  ["notification", env.NOTIFICATION_SERVICE_URL],
  ["review", env.REVIEW_SERVICE_URL],
] as const;

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

function clientKey(request: FastifyRequest) {
  return request.ip || "unknown";
}

app.addHook("onRequest", async (request, reply) => {
  const origin = request.headers.origin;
  if (origin && webOrigins.includes(origin)) {
    reply.header("access-control-allow-origin", origin);
    reply.header("vary", "origin");
    reply.header("access-control-allow-credentials", "true");
  }

  reply.header("access-control-allow-methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
  reply.header(
    "access-control-allow-headers",
    "authorization,content-type,x-request-id,x-payment-signature",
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
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + rateLimitWindowMs });
    reply.header("x-ratelimit-limit", String(rateLimitMax));
    reply.header("x-ratelimit-remaining", String(rateLimitMax - 1));
    return;
  }

  if (bucket.count >= rateLimitMax) {
    reply.header("retry-after", String(Math.ceil((bucket.resetAt - now) / 1000)));
    return reply.code(429).send({
      data: null,
      error: { code: "RATE_LIMITED", message: "Terlalu banyak request" },
      meta: { requestId: request.id },
    });
  }

  bucket.count += 1;
  reply.header("x-ratelimit-limit", String(rateLimitMax));
  reply.header("x-ratelimit-remaining", String(rateLimitMax - bucket.count));
});

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}, rateLimitWindowMs).unref();

for (const [prefix, upstream] of services) registerServiceProxy(app, { prefix, upstream });

app.get("/health", async () => ({
  data: { status: "ok", service: "api-gateway" },
  error: null,
  meta: {},
}));

app.get("/ready", async (_request, reply) => {
  const results = await Promise.all(
    services.map(async ([name, upstream]) => {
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

  return reply.code(unavailable.length === services.length ? 503 : 200).send({
    data: { status: unavailable.length ? "degraded" : "ready", ready, unavailable },
    error: null,
    meta: {},
  });
});

app.setNotFoundHandler((request, reply) => {
  return reply.code(404).send({
    data: null,
    error: { code: "NOT_FOUND", message: `Route ${request.method} ${request.url} tidak ditemukan` },
    meta: { requestId: request.id },
  });
});

app.listen({ port, host: "0.0.0.0" }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
