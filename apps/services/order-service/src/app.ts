import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { ZodError } from "zod";
import { PrismaClient } from "./generated/client";
import { env } from "./env";
import { createAuthGuard } from "@jasakita/service-kit";
import { CircuitBreaker } from "@jasakita/service-kit";
import { RabbitBroker } from "@jasakita/service-kit";
import { UpstreamError } from "@jasakita/service-kit";
import {
  brokerMetrics,
  createMetrics,
  createRequestId,
  loggerOptions,
  outboxMetrics,
  recordCircuitState,
  registerMetrics,
} from "@jasakita/observability";
import { OutboxPublisher } from "@jasakita/service-kit";
import { CreateOrderUseCase } from "./modules/orders/application/create-order.usecase";
import { GetOrderUseCase } from "./modules/orders/application/get-order.usecase";
import { ListOrdersUseCase } from "./modules/orders/application/list-orders.usecase";
import { TransitionOrderUseCase } from "./modules/orders/application/transition-order.usecase";
import {
  OrderConflictError,
  OrderForbiddenError,
  OrderNotFoundError,
} from "./modules/orders/domain/order.errors";
import {
  InvalidOrderTransitionError,
  OrderActorNotAllowedError,
} from "./modules/orders/domain/order-status";
import { CatalogClient } from "./modules/orders/infrastructure/catalog.client";
import { ProviderClient } from "./modules/orders/infrastructure/provider.client";
import { PrismaOrderRepository } from "./modules/orders/infrastructure/prisma-order.repository";
import { OrderController } from "./modules/orders/presentation/order.controller";
import { registerOrderRoutes } from "./modules/orders/presentation/order.routes";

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

  const metrics = createMetrics({ serviceName: "order-service" });
  registerMetrics(app, metrics);

  const prisma = new PrismaClient();
  const broker = new RabbitBroker(env.MESSAGE_BROKER_URL, { metrics: brokerMetrics(metrics) });
  const orders = new PrismaOrderRepository(prisma);
  const catalog = new CatalogClient(
    env.CATALOG_SERVICE_URL,
    new CircuitBreaker({
      name: "catalog-service",
      cooldownMs: 15_000,
      onStateChange: (name, state) => recordCircuitState(metrics, name, state),
    }),
  );
  const providers = new ProviderClient(
    env.PROVIDER_SERVICE_URL,
    new CircuitBreaker({
      name: "provider-service",
      cooldownMs: 15_000,
      onStateChange: (name, state) => recordCircuitState(metrics, name, state),
    }),
  );

  const controller = new OrderController(
    new CreateOrderUseCase(orders, catalog, providers),
    new GetOrderUseCase(orders, providers),
    new ListOrdersUseCase(orders, providers),
    new TransitionOrderUseCase(orders, providers),
  );

  const authGuard = createAuthGuard(env.JWT_SECRET);
  const outbox = new OutboxPublisher(
    prisma,
    broker,
    env.OUTBOX_POLL_INTERVAL_MS,
    outboxMetrics(metrics),
  );

  app.get("/health", async () => ({
    data: { status: "ok", service: "order-service" },
    error: null,
    meta: {},
  }));

  app.get("/ready", async (_request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return {
        data: { status: "ready", service: "order-service" },
        error: null,
        meta: {},
      };
    } catch {
      return reply
        .code(503)
        .send(errorBody(randomUUID(), "DATABASE_UNAVAILABLE", "Database belum siap"));
    }
  });

  await registerOrderRoutes(app, controller, authGuard);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply
        .code(400)
        .send(errorBody(request.id, "VALIDATION_ERROR", "Input tidak valid", error.flatten()));
    }

    if (error instanceof OrderNotFoundError) {
      return reply.code(404).send(errorBody(request.id, "NOT_FOUND", error.message));
    }

    if (error instanceof OrderForbiddenError) {
      return reply.code(403).send(errorBody(request.id, "FORBIDDEN", error.message));
    }

    if (error instanceof OrderConflictError) {
      return reply.code(409).send(errorBody(request.id, "CONFLICT", error.message));
    }

    if (
      error instanceof InvalidOrderTransitionError ||
      error instanceof OrderActorNotAllowedError
    ) {
      return reply.code(409).send(errorBody(request.id, "ORDER_INVALID_TRANSITION", error.message));
    }

    if (error instanceof UpstreamError) {
      const code =
        error.status === 404 ? "NOT_FOUND" : error.status === 403 ? "FORBIDDEN" : error.code;
      return reply.code(error.status).send(errorBody(request.id, code, error.message));
    }

    request.log.error({ err: error }, "Unhandled order-service error");
    return reply
      .code(500)
      .send(errorBody(request.id, "INTERNAL_ERROR", "Terjadi kesalahan internal"));
  });

  app.addHook("onClose", async () => {
    outbox.stop();
    await broker.close();
    await prisma.$disconnect();
  });

  return { app, prisma, broker, outbox, orders };
}
