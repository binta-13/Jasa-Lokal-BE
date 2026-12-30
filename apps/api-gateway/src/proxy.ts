import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { CircuitBreaker } from "@jasakita/service-kit";

type ProxyOptions = {
  prefix: string;
  upstream: string;
  timeoutMs?: number;
  breaker?: CircuitBreaker;
};

const allowedRequestHeaders = [
  "authorization",
  "content-type",
  "accept",
  "x-request-id",
  "x-payment-signature",
  "x-metrics-token",
  "cookie",
] as const;

function forwardedHeaders(request: FastifyRequest) {
  const headers: Record<string, string> = {
    "x-request-id": request.id,
    "x-forwarded-for": request.ip,
    "x-forwarded-proto": request.protocol,
  };

  for (const name of allowedRequestHeaders) {
    const value = request.headers[name];
    if (typeof value === "string") headers[name] = value;
  }

  return headers;
}

async function forward(request: FastifyRequest, reply: FastifyReply, options: ProxyOptions) {
  const rest = request.url.replace(`/api/v1/${options.prefix}`, "");
  // "/api/v1/provider?city=x" -> "/?city=x" (root resource service, mis. daftar provider)
  const suffix = rest.startsWith("/") ? rest : `/${rest}`;
  const target = `${options.upstream.replace(/\/$/, "")}${suffix}`;
  const hasBody = !["GET", "HEAD", "OPTIONS"].includes(request.method);
  const rawBody = (request as FastifyRequest & { rawBody?: Buffer }).rawBody;
  const body: string | Buffer | undefined =
    hasBody && request.body !== undefined
      ? (rawBody ?? JSON.stringify(request.body ?? {}))
      : undefined;

  const permit = options.breaker?.tryAcquire();
  if (permit && !permit.allowed) {
    reply.header("retry-after", String(Math.max(1, Math.ceil(permit.retryAfterMs / 1000))));
    return reply.code(503).send({
      data: null,
      error: {
        code: "CIRCUIT_OPEN",
        message: `Service ${options.prefix} sedang tidak tersedia`,
      },
      meta: { requestId: request.id },
    });
  }

  try {
    const response = await fetch(target, {
      method: request.method,
      headers: forwardedHeaders(request),
      body,
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
    });

    if (response.status >= 500 || response.status === 429) options.breaker?.recordFailure();
    else options.breaker?.recordSuccess();

    const contentType = response.headers.get("content-type");
    if (contentType) reply.header("content-type", contentType);

    const requestId = response.headers.get("x-request-id");
    if (requestId) reply.header("x-request-id", requestId);

    const setCookies = response.headers.getSetCookie();
    if (setCookies.length) reply.header("set-cookie", setCookies);

    const text = await response.text();
    return reply.code(response.status).send(text || undefined);
  } catch (error) {
    options.breaker?.recordFailure();

    const timedOut = error instanceof DOMException && error.name === "TimeoutError";
    request.log.error({ err: error, target }, "Gateway upstream request failed");
    return reply.code(timedOut ? 504 : 502).send({
      data: null,
      error: {
        code: timedOut ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNAVAILABLE",
        message: "Service sedang tidak tersedia",
      },
      meta: { requestId: request.id },
    });
  }
}

export function registerServiceProxy(app: FastifyInstance, options: ProxyOptions) {
  app.all(`/api/v1/${options.prefix}`, (request, reply) => forward(request, reply, options));
  app.all(`/api/v1/${options.prefix}/*`, (request, reply) => forward(request, reply, options));
}
