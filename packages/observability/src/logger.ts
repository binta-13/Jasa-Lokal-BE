/**
 * Structured logging options shared by every Fastify service. Sensitive
 * headers and common credential fields are redacted before they reach the
 * transport.
 */
export const loggerOptions = {
  level: process.env.LOG_LEVEL ?? "info",
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "res.headers.set-cookie",
      "*.password",
      "*.passwordHash",
      "*.token",
      "*.accessToken",
      "*.refreshToken",
      "*.secret",
    ],
    censor: "[redacted]",
  },
  serializers: {
    req(request: { id: string; method: string; url: string }) {
      return { id: request.id, method: request.method, url: request.url };
    },
  },
};
