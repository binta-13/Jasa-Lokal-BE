import { randomUUID } from "node:crypto";

type RequestWithHeaders = {
  headers: Record<string, string | string[] | undefined>;
};

/**
 * Preserve an upstream request/correlation ID when present, otherwise create
 * a new one. The gateway is the first hop, so the value is trusted only as an
 * opaque correlation token (never as identity).
 */
export function createRequestId(request: RequestWithHeaders): string {
  const header = request.headers["x-request-id"];
  const value = Array.isArray(header) ? header[0] : header;
  return value && value.length > 0 ? value : randomUUID();
}
