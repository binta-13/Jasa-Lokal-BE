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
  outboxMetrics,
  registerMetrics,
} from "@jasakita/observability";
import { OutboxPublisher } from "@jasakita/service-kit";
import { CreatePaymentFromOrderUseCase } from "./modules/payments/application/create-payment-from-order.usecase";
import { GetPaymentUseCase } from "./modules/payments/application/get-payment.usecase";
import { ProcessWebhookUseCase } from "./modules/payments/application/process-webhook.usecase";
import { InvalidPaymentTransitionError } from "./modules/payments/domain/payment-status";
import {
  InvalidWebhookSignatureError,
  PaymentConflictError,
  PaymentForbiddenError,
  PaymentNotFoundError,
} from "./modules/payments/domain/payment.errors";
import { PrismaPaymentRepository } from "./modules/payments/infrastructure/prisma-payment.repository";
import { PaymentController } from "./modules/payments/presentation/payment.controller";
import { registerPaymentRoutes } from "./modules/payments/presentation/payment.routes";

const errorBody = (requestId: string, code: string, message: string, details?: unknown) => ({
  data: null,
  error: { code, message, ...(details ? { details } : {}) },
  meta: { requestId },
});

export async function buildApp() {
  const app = Fastify({
    logger: loggerOptions,
    requestIdHeader: "x-request-id",
    genReqId: createRequestId,
    bodyLimit: 1_048_576,
  });

  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (request, body, done) => {
    (request as typeof request & { rawBody?: Buffer }).rawBody = body as Buffer;
    try {
      done(null, JSON.parse((body as Buffer).toString("utf8")));
    } catch (error) {
      done(error as Error, undefined);
    }
  });

  const metrics = createMetrics({ serviceName: "payment-service" });
  registerMetrics(app, metrics);

  const prisma = new PrismaClient();
  const broker = new RabbitBroker(env.MESSAGE_BROKER_URL, { metrics: brokerMetrics(metrics) });
  const payments = new PrismaPaymentRepository(prisma);
  const createFromOrder = new CreatePaymentFromOrderUseCase(payments, env.PAYMENT_PROVIDER);
  const processWebhook = new ProcessWebhookUseCase(payments);
  const getPayment = new GetPaymentUseCase(payments);

  const controller = new PaymentController(getPayment, processWebhook, env.PAYMENT_WEBHOOK_SECRET);
  const authGuard = createAuthGuard(env.JWT_SECRET);
  const outbox = new OutboxPublisher(
    prisma,
    broker,
    env.OUTBOX_POLL_INTERVAL_MS,
    outboxMetrics(metrics),
  );

  app.get("/health", async () => ({
    data: { status: "ok", service: "payment-service" },
    error: null,
    meta: {},
  }));

  app.get("/ready", async (_request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return {
        data: { status: "ready", service: "payment-service" },
        error: null,
        meta: {},
      };
    } catch {
      return reply
        .code(503)
        .send(errorBody(randomUUID(), "DATABASE_UNAVAILABLE", "Database belum siap"));
    }
  });

  await registerPaymentRoutes(app, controller, authGuard);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply
        .code(400)
        .send(errorBody(request.id, "VALIDATION_ERROR", "Input tidak valid", error.flatten()));
    }

    if (error instanceof InvalidWebhookSignatureError) {
      return reply
        .code(401)
        .send(errorBody(request.id, "PAYMENT_INVALID_SIGNATURE", error.message));
    }

    if (error instanceof PaymentNotFoundError) {
      return reply.code(404).send(errorBody(request.id, "NOT_FOUND", error.message));
    }

    if (error instanceof PaymentForbiddenError) {
      return reply.code(403).send(errorBody(request.id, "FORBIDDEN", error.message));
    }

    if (error instanceof PaymentConflictError) {
      return reply.code(409).send(errorBody(request.id, "CONFLICT", error.message));
    }

    if (error instanceof InvalidPaymentTransitionError) {
      return reply.code(409).send(errorBody(request.id, "CONFLICT", error.message));
    }

    request.log.error({ err: error }, "Unhandled payment-service error");
    return reply
      .code(500)
      .send(errorBody(request.id, "INTERNAL_ERROR", "Terjadi kesalahan internal"));
  });

  app.addHook("onClose", async () => {
    outbox.stop();
    await broker.close();
    await prisma.$disconnect();
  });

  return { app, prisma, broker, outbox, createFromOrder };
}
