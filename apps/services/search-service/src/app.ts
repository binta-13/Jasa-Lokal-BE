import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { ZodError } from "zod";
import { PrismaClient } from "./generated/client";
import { env } from "./env";
import { RabbitBroker } from "@jasakita/service-kit";
import {
  brokerMetrics,
  createMetrics,
  createRequestId,
  loggerOptions,
  registerMetrics,
} from "@jasakita/observability";
import { PrismaSearchRepository } from "./modules/search/infrastructure/prisma-search.repository";
import { SearchController } from "./modules/search/presentation/search.controller";
import { registerSearchRoutes } from "./modules/search/presentation/search.routes";

const errorBody = (requestId: string, code: string, message: string) => ({
  data: null,
  error: { code, message },
  meta: { requestId },
});

export async function buildApp() {
  const app = Fastify({
    logger: loggerOptions,
    requestIdHeader: "x-request-id",
    genReqId: createRequestId,
    bodyLimit: 1_048_576,
  });

  const metrics = createMetrics({ serviceName: "search-service" });
  registerMetrics(app, metrics);

  const prisma = new PrismaClient();
  const broker = new RabbitBroker(env.MESSAGE_BROKER_URL, { metrics: brokerMetrics(metrics) });
  const search = new PrismaSearchRepository(prisma);
  const controller = new SearchController(search);

  app.get("/health", async () => ({
    data: { status: "ok", service: "search-service" },
    error: null,
    meta: {},
  }));

  app.get("/ready", async (_request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { data: { status: "ready", service: "search-service" }, error: null, meta: {} };
    } catch {
      return reply
        .code(503)
        .send(errorBody(randomUUID(), "DATABASE_UNAVAILABLE", "Database belum siap"));
    }
  });

  await registerSearchRoutes(app, controller);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send(errorBody(request.id, "VALIDATION_ERROR", "Input tidak valid"));
    }
    request.log.error({ err: error }, "Unhandled search-service error");
    return reply
      .code(500)
      .send(errorBody(request.id, "INTERNAL_ERROR", "Terjadi kesalahan internal"));
  });

  app.addHook("onClose", async () => {
    await broker.close();
    await prisma.$disconnect();
  });

  return { app, broker, search };
}
