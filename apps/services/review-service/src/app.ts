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
import { CreateReviewUseCase } from "./modules/reviews/application/create-review.usecase";
import { GetReviewUseCase } from "./modules/reviews/application/get-review.usecase";
import { ListProviderReviewsUseCase } from "./modules/reviews/application/list-provider-reviews.usecase";
import { RegisterOrderCompletedUseCase } from "./modules/reviews/application/register-order-completed.usecase";
import {
  ReviewAlreadyExistsError,
  ReviewForbiddenError,
  ReviewNotEligibleError,
  ReviewNotFoundError,
} from "./modules/reviews/domain/review.errors";
import { InvalidRatingError } from "./modules/reviews/domain/review.entity";
import { PrismaReviewRepository } from "./modules/reviews/infrastructure/prisma-review.repository";
import { ReviewController } from "./modules/reviews/presentation/review.controller";
import { registerReviewRoutes } from "./modules/reviews/presentation/review.routes";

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

  const metrics = createMetrics({ serviceName: "review-service" });
  registerMetrics(app, metrics);

  const prisma = new PrismaClient();
  const broker = new RabbitBroker(env.MESSAGE_BROKER_URL, { metrics: brokerMetrics(metrics) });
  const reviews = new PrismaReviewRepository(prisma);

  const controller = new ReviewController(
    new CreateReviewUseCase(reviews),
    new GetReviewUseCase(reviews),
    new ListProviderReviewsUseCase(reviews),
  );
  const registerOrderCompleted = new RegisterOrderCompletedUseCase(reviews);

  const authGuard = createAuthGuard(env.JWT_SECRET);
  const outbox = new OutboxPublisher(
    prisma,
    broker,
    env.OUTBOX_POLL_INTERVAL_MS,
    outboxMetrics(metrics),
  );

  app.get("/health", async () => ({
    data: { status: "ok", service: "review-service" },
    error: null,
    meta: {},
  }));

  app.get("/ready", async (_request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { data: { status: "ready", service: "review-service" }, error: null, meta: {} };
    } catch {
      return reply
        .code(503)
        .send(errorBody(randomUUID(), "DATABASE_UNAVAILABLE", "Database belum siap"));
    }
  });

  await registerReviewRoutes(app, controller, authGuard);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send(errorBody(request.id, "VALIDATION_ERROR", "Input tidak valid"));
    }
    if (error instanceof InvalidRatingError) {
      return reply.code(400).send(errorBody(request.id, "INVALID_RATING", error.message));
    }
    if (error instanceof ReviewNotFoundError) {
      return reply.code(404).send(errorBody(request.id, "NOT_FOUND", error.message));
    }
    if (error instanceof ReviewForbiddenError) {
      return reply.code(403).send(errorBody(request.id, "FORBIDDEN", error.message));
    }
    if (error instanceof ReviewNotEligibleError) {
      return reply.code(409).send(errorBody(request.id, "REVIEW_NOT_ELIGIBLE", error.message));
    }
    if (error instanceof ReviewAlreadyExistsError) {
      return reply.code(409).send(errorBody(request.id, "REVIEW_EXISTS", error.message));
    }
    request.log.error({ err: error }, "Unhandled review-service error");
    return reply
      .code(500)
      .send(errorBody(request.id, "INTERNAL_ERROR", "Terjadi kesalahan internal"));
  });

  app.addHook("onClose", async () => {
    outbox.stop();
    await broker.close();
    await prisma.$disconnect();
  });

  return { app, broker, outbox, registerOrderCompleted };
}
