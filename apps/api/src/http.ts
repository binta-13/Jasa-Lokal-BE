import type { ErrorRequestHandler, RequestHandler } from "express";
import { randomUUID } from "node:crypto";

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const requestId: RequestHandler = (req, res, next) => {
  const id = req.header("x-request-id")?.trim() || randomUUID();
  res.setHeader("x-request-id", id);
  res.locals.requestId = id;
  next();
};

export const securityHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("x-frame-options", "DENY");
  res.setHeader("referrer-policy", "no-referrer");
  next();
};

export const cors: RequestHandler = (req, res, next) => {
  const configuredOrigin = process.env.CORS_ORIGIN || "http://localhost:3000";
  const origin = req.header("origin");
  if (origin && (configuredOrigin === "*" || origin === configuredOrigin)) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "Origin");
    res.setHeader("access-control-allow-credentials", "true");
  }
  res.setHeader("access-control-allow-headers", "Content-Type, Authorization, X-Request-Id");
  res.setHeader("access-control-allow-methods", "GET,POST,PATCH,DELETE,OPTIONS");
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
};

export const notFound: RequestHandler = (req, _res, next) => {
  next(new HttpError(404, "NOT_FOUND", `Route ${req.method} ${req.path} tidak ditemukan`));
};

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  const isHttpError = error instanceof HttpError;
  const statusCode = isHttpError ? error.statusCode : 500;
  const code = isHttpError ? error.code : "INTERNAL_SERVER_ERROR";
  const message = isHttpError ? error.message : "Terjadi kesalahan pada server";

  if (statusCode >= 500) {
    console.error("Unhandled request error", {
      requestId: res.locals.requestId,
      method: req.method,
      path: req.path,
      error,
    });
  }

  res.status(statusCode).json({
    data: null,
    error: { code, message, ...(isHttpError && error.details !== undefined ? { details: error.details } : {}) },
    meta: { requestId: res.locals.requestId },
  });
};
