import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

type ProxyOptions = {
  prefix: string;
  upstream: string;
};

const allowedRequestHeaders = [
  "authorization",
  "content-type",
  "accept",
  "x-request-id",
  "x-payment-signature",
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
  const suffix = request.url.replace(`/api/v1/${options.prefix}`, "") || "/";
  const target = `${options.upstream.replace(/\/$/, "")}${suffix}`;
  const hasBody = !["GET", "HEAD", "OPTIONS"].includes(request.method);
  const rawBody = (request as FastifyRequest & { rawBody?: Buffer }).rawBody;
  const body: string | Buffer | undefined = hasBody
    ? rawBody
      ? rawBody
      : JSON.stringify(request.body ?? {})
    : undefined;

  try {
    const response = await fetch(target, {
      method: request.method,
      headers: forwardedHeaders(request),
      body,
      signal: AbortSignal.timeout(5000),
    });

    const contentType = response.headers.get("content-type");
    if (contentType) reply.header("content-type", contentType);

    const requestId = response.headers.get("x-request-id");
    if (requestId) reply.header("x-request-id", requestId);

    const text = await response.text();
    return reply.code(response.status).send(text || undefined);
  } catch (error) {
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
