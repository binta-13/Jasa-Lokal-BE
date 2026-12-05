import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

type ProxyOptions = {
  prefix: string;
  upstream: string;
};

const forwardedHeaders = (request: FastifyRequest) => ({
  ...(request.headers.authorization ? { authorization: request.headers.authorization } : {}),
  ...(request.headers.cookie ? { cookie: request.headers.cookie } : {}),
  ...(request.body !== undefined && request.headers["content-type"] ? { "content-type": request.headers["content-type"] } : {}),
  "x-request-id": request.id,
});

async function forward(request: FastifyRequest, reply: FastifyReply, options: ProxyOptions) {
  const rest = request.url.replace(`/api/v1/${options.prefix}`, "");
  // "/api/v1/provider?city=x" -> "/?city=x" (root resource service, mis. daftar provider)
  const suffix = rest.startsWith("/") ? rest : `/${rest}`;
  const target = `${options.upstream.replace(/\/$/, "")}${suffix}`;

  try {
    const response = await fetch(target, {
      method: request.method,
      headers: forwardedHeaders(request),
      // Kirim body hanya jika klien mengirim body; POST tanpa body (refresh/logout) tetap tanpa body.
      body: ["GET", "HEAD"].includes(request.method) || request.body === undefined ? undefined : JSON.stringify(request.body),
      signal: AbortSignal.timeout(3000),
    });

    const contentType = response.headers.get("content-type");
    if (contentType) reply.header("content-type", contentType);
    // Teruskan cookie sesi dari service ke browser (bisa lebih dari satu Set-Cookie).
    const setCookies = response.headers.getSetCookie();
    if (setCookies.length) reply.header("set-cookie", setCookies);
    return reply.code(response.status).send(await response.text());
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "TimeoutError";
    request.log.error({ error, target }, "Gateway upstream request failed");
    return reply.code(timedOut ? 504 : 502).send({
      data: null,
      error: { code: timedOut ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNAVAILABLE", message: "Service sedang tidak tersedia" },
      meta: { requestId: request.id },
    });
  }
}

export function registerServiceProxy(app: FastifyInstance, options: ProxyOptions) {
  app.all(`/api/v1/${options.prefix}`, (request, reply) => forward(request, reply, options));
  app.all(`/api/v1/${options.prefix}/*`, (request, reply) => forward(request, reply, options));
}
