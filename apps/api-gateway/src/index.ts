import "./tracing";
import { buildApp } from "./app";
import { env } from "./env";
import { shutdownTracing } from "@jasakita/observability";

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

const app = buildApp({
  webOrigins: (env.WEB_ORIGIN ?? env.CORS_ORIGIN ?? "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  trustProxy: env.TRUST_PROXY,
  rateLimitWindowMs: env.RATE_LIMIT_WINDOW_MS,
  rateLimitMax: env.RATE_LIMIT_MAX,
  authRateLimitWindowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
  authRateLimitMax: env.AUTH_RATE_LIMIT_MAX,
  metricsToken: env.METRICS_TOKEN,
  services,
});

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "Shutting down api-gateway");
  await app.close();
  await shutdownTracing();
  process.exit(0);
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

app.listen({ port: env.PORT, host: "0.0.0.0" }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
