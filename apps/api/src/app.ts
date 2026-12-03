import express from "express";
import { cors, errorHandler, notFound, requestId, securityHeaders } from "./http";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(requestId, securityHeaders, cors, express.json({ limit: "1mb" }));

  app.get("/health", (_req, res) => {
    res.status(200).json({ data: { status: "ok", service: "jasakita-api" }, error: null, meta: {} });
  });

  app.use(notFound, errorHandler);
  return app;
}
