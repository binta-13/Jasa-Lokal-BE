import { diag, DiagConsoleLogger, DiagLogLevel } from "@opentelemetry/api";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { AmqplibInstrumentation } from "@opentelemetry/instrumentation-amqplib";
import { FastifyInstrumentation } from "@opentelemetry/instrumentation-fastify";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { Resource } from "@opentelemetry/resources";
import { NodeSDK } from "@opentelemetry/sdk-node";

export type StartTracingOptions = {
  /** Force tracing even when no OTLP endpoint is configured. */
  enabled?: boolean;
  /** OTLP/HTTP endpoint, e.g. "http://otel-collector:4318". */
  endpoint?: string;
  /** Service version reported as the `service.version` resource attribute. */
  version?: string;
};

let sdk: NodeSDK | undefined;

function isEnabled(endpoint: string | undefined): endpoint is string {
  return typeof endpoint === "string" && endpoint.trim().length > 0;
}

/**
 * Starts OpenTelemetry tracing when an OTLP endpoint is configured.
 *
 * This function must run before Fastify, amqplib and other instrumented
 * modules are imported. Each service therefore has a tiny `src/tracing.ts`
 * that is imported first by its entrypoint.
 *
 * When `OTEL_EXPORTER_OTLP_ENDPOINT` is unset tracing stays disabled, so local
 * development and unit tests do not need a collector.
 */
export function startTracing(serviceName: string, options: StartTracingOptions = {}): void {
  if (sdk) return;

  const endpoint = options.endpoint ?? process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!isEnabled(endpoint) && options.enabled !== true) return;

  if (process.env.OTEL_DIAG_LOG_LEVEL) {
    const level = process.env.OTEL_DIAG_LOG_LEVEL.toLowerCase();
    diag.setLogger(
      new DiagConsoleLogger(),
      level === "debug" ? DiagLogLevel.DEBUG : DiagLogLevel.ERROR,
    );
  }

  sdk = new NodeSDK({
    resource: new Resource({
      "service.name": serviceName,
      "service.version": options.version ?? process.env.SERVICE_VERSION ?? "0.1.0",
      "deployment.environment": process.env.NODE_ENV ?? "development",
    }),
    traceExporter: new OTLPTraceExporter(
      isEnabled(endpoint) ? { url: `${endpoint.replace(/\/$/, "")}/v1/traces` } : undefined,
    ),
    instrumentations: [
      new HttpInstrumentation({
        ignoreIncomingRequestHook: (request) =>
          ["/health", "/ready", "/metrics"].some((path) => request.url?.startsWith(path)),
      }),
      new FastifyInstrumentation(),
      new AmqplibInstrumentation(),
    ],
  });

  sdk.start();
}

/**
 * Flushes pending spans and stops the SDK. Safe to call when tracing was never
 * enabled.
 */
export async function shutdownTracing(): Promise<void> {
  const active = sdk;
  sdk = undefined;
  if (active) await active.shutdown();
}
