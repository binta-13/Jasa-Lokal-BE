import { CircuitBreaker, CircuitOpenError } from "./circuit-breaker";

export type FetchJsonOptions = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  retries?: number;
  requestId?: string;
  /**
   * Optional circuit breaker. The breaker wraps the whole retry sequence so a
   * single unavailable upstream is counted once, not once per retry.
   */
  breaker?: CircuitBreaker;
};

export class UpstreamError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "UpstreamError";
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function parseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isFailure(error: unknown): boolean {
  if (error instanceof UpstreamError) return error.status >= 500 || error.status === 429;
  return true;
}

async function fetchJsonWithRetry<T>(url: string, options: FetchJsonOptions = {}): Promise<T> {
  const {
    method = "GET",
    headers = {},
    body,
    timeoutMs = 3000,
    retries = method === "GET" ? 2 : 0,
    requestId,
  } = options;

  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        method,
        headers: {
          accept: "application/json",
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
          ...(requestId ? { "x-request-id": requestId } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });

      const text = await response.text();
      const payload = parseBody(text) as { error?: { code?: string; message?: string } } | null;

      if (!response.ok) {
        throw new UpstreamError(
          response.status,
          payload?.error?.code ?? "UPSTREAM_ERROR",
          payload?.error?.message ?? `Upstream request gagal (${response.status})`,
        );
      }

      return payload as T;
    } catch (error) {
      lastError = error;
      const retryable =
        error instanceof UpstreamError ? error.status >= 500 || error.status === 429 : true;

      if (!retryable || attempt === retries) break;
      await sleep(150 * 2 ** attempt + Math.floor(Math.random() * 100));
    }
  }

  if (lastError instanceof UpstreamError) throw lastError;
  throw new UpstreamError(502, "UPSTREAM_UNAVAILABLE", "Service upstream tidak tersedia");
}

/**
 * Small JSON HTTP client for service-to-service calls. Every call has a
 * timeout, retries are bounded and only safe/idempotent requests are retried by
 * default, and both network failures and 5xx/429 responses use exponential
 * backoff with jitter.
 *
 * Pass a shared `breaker` to protect a specific upstream from cascading
 * failures. Rejections surface as `UpstreamError` with status 503 and code
 * `CIRCUIT_OPEN`.
 */
export async function fetchJson<T>(url: string, options: FetchJsonOptions = {}): Promise<T> {
  if (!options.breaker) return fetchJsonWithRetry<T>(url, options);

  try {
    return await options.breaker.execute(() => fetchJsonWithRetry<T>(url, options), isFailure);
  } catch (error) {
    if (error instanceof CircuitOpenError) {
      throw new UpstreamError(503, "CIRCUIT_OPEN", error.message);
    }
    throw error;
  }
}
