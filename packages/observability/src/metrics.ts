import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from "prom-client";

export type MetricsOptions = {
  /** Value used for the `service` label on every series. */
  serviceName: string;
  /** Disable Node.js process/runtime collectors (useful in unit tests). */
  collectDefaultMetrics?: boolean;
};

export type HttpMetricLabels = {
  method: string;
  route: string;
  status: string;
};

export type EventMetricLabels = {
  event_type: string;
};

export type ConsumerMetricLabels = {
  event_type: string;
  result: "processed" | "failed" | "dlq";
};

export type CircuitMetricLabels = {
  breaker: string;
  state: "closed" | "open" | "half_open";
};

export type ServiceMetrics = {
  registry: Registry;
  httpRequestsTotal: Counter<keyof HttpMetricLabels>;
  httpRequestDurationSeconds: Histogram<keyof HttpMetricLabels>;
  outboxPublishedTotal: Counter<keyof EventMetricLabels>;
  outboxPublishFailedTotal: Counter<keyof EventMetricLabels>;
  consumerMessagesTotal: Counter<keyof ConsumerMetricLabels>;
  circuitBreakerState: Gauge<keyof CircuitMetricLabels>;
  /** Prometheus text exposition. */
  render(): Promise<string>;
  /** Content type that must be sent with the exposition. */
  readonly contentType: string;
};

/** Names of technical endpoints that must not pollute request metrics. */
const ignoredRoutes = new Set(["/metrics", "/health", "/ready"]);

const startedAt = Symbol("jasakita.metrics.startedAt");

type InstrumentedRequest = FastifyRequest & {
  [startedAt]?: bigint;
};

/**
 * Creates an isolated Prometheus registry per service. Every series carries a
 * `service` default label, so a single Prometheus server can scrape all
 * services without metric name collisions.
 */
export function createMetrics(options: MetricsOptions): ServiceMetrics {
  const registry = new Registry();
  registry.setDefaultLabels({ service: options.serviceName });

  if (options.collectDefaultMetrics !== false) {
    collectDefaultMetrics({ register: registry });
  }

  const httpRequestsTotal = new Counter({
    name: "http_requests_total",
    help: "Total number of HTTP requests handled by the service.",
    labelNames: ["method", "route", "status"],
    registers: [registry],
  });

  const httpRequestDurationSeconds = new Histogram({
    name: "http_request_duration_seconds",
    help: "HTTP request latency in seconds.",
    labelNames: ["method", "route", "status"],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [registry],
  });

  const outboxPublishedTotal = new Counter({
    name: "outbox_published_total",
    help: "Total outbox events published to the broker after confirmation.",
    labelNames: ["event_type"],
    registers: [registry],
  });

  const outboxPublishFailedTotal = new Counter({
    name: "outbox_publish_failed_total",
    help: "Total outbox publish attempts that failed before broker confirmation.",
    labelNames: ["event_type"],
    registers: [registry],
  });

  const consumerMessagesTotal = new Counter({
    name: "consumer_messages_total",
    help: "Total consumed messages by result.",
    labelNames: ["event_type", "result"],
    registers: [registry],
  });

  const circuitBreakerState = new Gauge({
    name: "circuit_breaker_state",
    help: "Circuit breaker state (1 = active state).",
    labelNames: ["breaker", "state"],
    registers: [registry],
  });

  return {
    registry,
    httpRequestsTotal,
    httpRequestDurationSeconds,
    outboxPublishedTotal,
    outboxPublishFailedTotal,
    consumerMessagesTotal,
    circuitBreakerState,
    contentType: registry.contentType,
    render: () => registry.metrics(),
  };
}

export function outboxMetrics(metrics: ServiceMetrics) {
  return {
    onPublished: (eventType: string) => metrics.outboxPublishedTotal.inc({ event_type: eventType }),
    onPublishFailed: (eventType: string) =>
      metrics.outboxPublishFailedTotal.inc({ event_type: eventType }),
  };
}

export function brokerMetrics(metrics: ServiceMetrics) {
  return {
    onConsumed: (eventType: string, result: "processed" | "failed" | "dlq") =>
      metrics.consumerMessagesTotal.inc({ event_type: eventType, result }),
  };
}

export function recordCircuitState(
  metrics: ServiceMetrics,
  breaker: string,
  state: "closed" | "open" | "half-open",
) {
  const normalized = state === "half-open" ? "half_open" : state;
  for (const s of ["closed", "open", "half_open"] as const) {
    metrics.circuitBreakerState.set({ breaker, state: s }, s === normalized ? 1 : 0);
  }
}

function routeLabel(request: FastifyRequest): string {
  // Fastify exposes the matched route template (e.g. "/orders/:id"), which
  // keeps label cardinality bounded even for parameterised paths.
  const route = request.routeOptions?.url;
  return route && route.length > 0 ? route : "unmatched";
}

function observe(metrics: ServiceMetrics, request: FastifyRequest, reply: FastifyReply) {
  const start = (request as InstrumentedRequest)[startedAt];
  if (start === undefined) return;

  const route = routeLabel(request);
  if (ignoredRoutes.has(route)) return;

  const labels: HttpMetricLabels = {
    method: request.method,
    route,
    status: String(reply.statusCode),
  };

  metrics.httpRequestsTotal.inc(labels);
  metrics.httpRequestDurationSeconds.observe(
    labels,
    Number(process.hrtime.bigint() - start) / 1_000_000_000,
  );
}

/**
 * Registers request instrumentation and the `/metrics` scrape endpoint on a
 * Fastify instance. The endpoint is only reachable on the internal network
 * because domain services are never exposed by the gateway.
 */
export function registerMetrics(app: FastifyInstance, metrics: ServiceMetrics): void {
  app.addHook("onRequest", async (request) => {
    (request as InstrumentedRequest)[startedAt] = process.hrtime.bigint();
  });

  app.addHook("onResponse", async (request, reply) => {
    observe(metrics, request, reply);
  });

  app.get("/metrics", async (_request, reply) => {
    reply.type(metrics.contentType);
    return metrics.render();
  });
}
