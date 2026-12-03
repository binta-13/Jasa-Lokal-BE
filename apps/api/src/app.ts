import express from "express";
import { cors, errorHandler, notFound, requestId, securityHeaders } from "./http";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(requestId, securityHeaders, cors, express.json({ limit: "1mb" }));

  const health = (_req: express.Request, res: express.Response) => {
    res.status(200).json({ data: { status: "ok", service: "jasakita-api" }, error: null, meta: {} });
  };

  app.get("/health", health);
  app.get("/api/v1/health", health);

  app.use(notFound, errorHandler);
  return app;
}
