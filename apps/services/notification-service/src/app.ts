import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { ZodError } from "zod";
import { PrismaClient } from "./generated/client";
import { env } from "./env";
import { createAuthGuard } from "@jasakita/service-kit";
import { RabbitBroker } from "@jasakita/service-kit";
import {
  brokerMetrics,
  createMetrics,
  createRequestId,
  loggerOptions,
  registerMetrics,
} from "@jasakita/observability";
import {
  CreateNotificationFromEventUseCase,
  ListNotificationsUseCase,
  MarkNotificationReadUseCase,
} from "./modules/notifications/application/notification.usecases";
import { PrismaNotificationRepository } from "./modules/notifications/infrastructure/prisma-notification.repository";
import { NotificationController } from "./modules/notifications/presentation/notification.controller";
import { registerNotificationRoutes } from "./modules/notifications/presentation/notification.routes";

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

  const metrics = createMetrics({ serviceName: "notification-service" });
  registerMetrics(app, metrics);

  const prisma = new PrismaClient();
  const broker = new RabbitBroker(env.MESSAGE_BROKER_URL, { metrics: brokerMetrics(metrics) });
  const notifications = new PrismaNotificationRepository(prisma);

  const controller = new NotificationController(
    new ListNotificationsUseCase(notifications),
    new MarkNotificationReadUseCase(notifications),
  );
  const createNotification = new CreateNotificationFromEventUseCase(notifications);

  const authGuard = createAuthGuard(env.JWT_SECRET);

  app.get("/health", async () => ({
    data: { status: "ok", service: "notification-service" },
    error: null,
    meta: {},
  }));

  app.get("/ready", async (_request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { data: { status: "ready", service: "notification-service" }, error: null, meta: {} };
    } catch {
      return reply
        .code(503)
        .send(errorBody(randomUUID(), "DATABASE_UNAVAILABLE", "Database belum siap"));
    }
  });

  await registerNotificationRoutes(app, controller, notifications, authGuard);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send(errorBody(request.id, "VALIDATION_ERROR", "Input tidak valid"));
    }
    request.log.error({ err: error }, "Unhandled notification-service error");
    return reply
      .code(500)
      .send(errorBody(request.id, "INTERNAL_ERROR", "Terjadi kesalahan internal"));
  });

  app.addHook("onClose", async () => {
    await broker.close();
    await prisma.$disconnect();
  });

  return { app, broker, createNotification };
}
