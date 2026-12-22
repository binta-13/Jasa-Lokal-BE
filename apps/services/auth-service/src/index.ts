import "./tracing";
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { ZodError } from "zod";
import {
  loginRequestSchema,
  refreshRequestSchema,
  registerRequestSchema,
  type RegisterRequest,
} from "@jasakita/contracts";
import { Prisma, PrismaClient } from "./generated/client";
import { env } from "./env";
import { hashPassword, verifyPassword } from "./auth/password";
import {
  createAuthGuard,
  createEventEnvelope,
  OutboxPublisher,
  RabbitBroker,
  signAccessToken,
  type AuthenticatedRequest,
} from "@jasakita/service-kit";
import { createRefreshToken, hashRefreshToken } from "./auth/tokens";
import {
  brokerMetrics,
  createMetrics,
  createRequestId,
  loggerOptions,
  outboxMetrics,
  registerMetrics,
  shutdownTracing,
} from "@jasakita/observability";

const app = Fastify({
  logger: loggerOptions,
  requestIdHeader: "x-request-id",
  genReqId: createRequestId,
  bodyLimit: 1_048_576,
});

const metrics = createMetrics({ serviceName: "auth-service" });
registerMetrics(app, metrics);

const prisma = new PrismaClient();
const broker = new RabbitBroker(env.MESSAGE_BROKER_URL, { metrics: brokerMetrics(metrics) });
const outbox = new OutboxPublisher(
  prisma,
  broker,
  env.OUTBOX_POLL_INTERVAL_MS,
  outboxMetrics(metrics),
);

const errorBody = (requestId: string, code: string, message: string, details?: unknown) => ({
  data: null,
  error: { code, message, ...(details ? { details } : {}) },
  meta: { requestId },
});

const authGuard = createAuthGuard(env.JWT_SECRET);

function sessionPayload(
  user: {
    id: string;
    name: string;
    email: string;
    role: "USER" | "ADMIN";
    avatarUrl: string | null;
  },
  refreshToken: string,
) {
  const accessToken = signAccessToken(
    {
      sub: user.id,
      role: user.role,
      exp: Math.floor(Date.now() / 1000) + env.ACCESS_TOKEN_TTL_SECONDS,
    },
    env.JWT_SECRET,
  );
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      avatarUrl: user.avatarUrl,
    },
    accessToken,
    refreshToken,
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
  };
}

async function issueRefreshToken(userId: string) {
  const refreshToken = createRefreshToken();
  const tokenHash = hashRefreshToken(refreshToken);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({ data: { userId, tokenHash, expiresAt } });
  return refreshToken;
}

app.get("/health", async () => ({
  data: { status: "ok", service: "auth-service" },
  error: null,
  meta: {},
}));
app.get("/ready", async (_request, reply) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { data: { status: "ready", service: "auth-service" }, error: null, meta: {} };
  } catch {
    return reply
      .code(503)
      .send(errorBody(randomUUID(), "DATABASE_UNAVAILABLE", "Database belum siap"));
  }
});

app.post("/register", async (request, reply) => {
  try {
    const body = registerRequestSchema.parse(request.body) as RegisterRequest;
    const normalizedEmail = body.email.trim().toLowerCase();

    const result = await prisma.$transaction(async (tx) => {
      if (await tx.user.findUnique({ where: { email: normalizedEmail } })) {
        return { conflict: true as const };
      }

      const user = await tx.user.create({
        data: {
          name: body.name.trim(),
          email: normalizedEmail,
          phone: body.phone?.trim(),
          passwordHash: await hashPassword(body.password),
        },
      });

      const refreshToken = createRefreshToken();
      const tokenHash = hashRefreshToken(refreshToken);
      const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
      await tx.refreshToken.create({ data: { userId: user.id, tokenHash, expiresAt } });

      const event = createEventEnvelope({
        eventType: "identity.user-registered.v1",
        producer: "auth-service",
        correlationId: request.id,
        data: {
          userId: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          registeredAt: user.createdAt.toISOString(),
        },
      });

      await tx.outboxEvent.create({
        data: {
          aggregateType: "User",
          aggregateId: user.id,
          eventType: event.eventType,
          payload: event as Prisma.InputJsonValue,
        },
      });

      return { conflict: false as const, user, refreshToken };
    });

    if (result.conflict) {
      return reply
        .code(409)
        .send(errorBody(request.id, "EMAIL_ALREADY_REGISTERED", "Email sudah terdaftar"));
    }

    return reply.code(201).send({
      data: sessionPayload(result.user, result.refreshToken),
      error: null,
      meta: { requestId: request.id },
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return reply
        .code(400)
        .send(errorBody(request.id, "VALIDATION_ERROR", "Input tidak valid", error.flatten()));
    }
    request.log.error({ err: error }, "Register failed");
    return reply
      .code(500)
      .send(errorBody(request.id, "INTERNAL_ERROR", "Terjadi kesalahan internal"));
  }
});

app.post("/login", async (request, reply) => {
  try {
    const body = loginRequestSchema.parse(request.body);
    const user = await prisma.user.findUnique({
      where: { email: body.email.trim().toLowerCase() },
    });
    if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
      return reply
        .code(401)
        .send(errorBody(request.id, "INVALID_CREDENTIALS", "Email atau password salah"));
    }

    const refreshToken = await issueRefreshToken(user.id);
    return reply.send({
      data: sessionPayload(user, refreshToken),
      error: null,
      meta: { requestId: request.id },
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return reply
        .code(400)
        .send(errorBody(request.id, "VALIDATION_ERROR", "Input tidak valid", error.flatten()));
    }
    request.log.error({ err: error }, "Login failed");
    return reply
      .code(500)
      .send(errorBody(request.id, "INTERNAL_ERROR", "Terjadi kesalahan internal"));
  }
});

app.post("/refresh", async (request, reply) => {
  try {
    const body = refreshRequestSchema.parse(request.body);
    const tokenHash = hashRefreshToken(body.refreshToken);
    const record = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!record || record.revokedAt || record.expiresAt.getTime() <= Date.now()) {
      return reply
        .code(401)
        .send(errorBody(request.id, "UNAUTHENTICATED", "Refresh token tidak valid"));
    }

    const newRefreshToken = createRefreshToken();
    const nextHash = hashRefreshToken(newRefreshToken);
    const nextExpiry = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

    const rotated = await prisma.$transaction(async (tx) => {
      const revoked = await tx.refreshToken.updateMany({
        where: { id: record.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (revoked.count === 0) return false;

      await tx.refreshToken.create({
        data: { userId: record.userId, tokenHash: nextHash, expiresAt: nextExpiry },
      });
      return true;
    });

    if (!rotated) {
      return reply
        .code(401)
        .send(errorBody(request.id, "UNAUTHENTICATED", "Refresh token sudah digunakan"));
    }

    return reply.send({
      data: sessionPayload(record.user, newRefreshToken),
      error: null,
      meta: { requestId: request.id },
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return reply
        .code(400)
        .send(errorBody(request.id, "VALIDATION_ERROR", "Input tidak valid", error.flatten()));
    }
    request.log.error({ err: error }, "Refresh failed");
    return reply
      .code(500)
      .send(errorBody(request.id, "INTERNAL_ERROR", "Terjadi kesalahan internal"));
  }
});

app.post("/logout", { preHandler: authGuard }, async (request, reply) => {
  const body = request.body as { refreshToken?: string } | undefined;
  if (body?.refreshToken) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash: hashRefreshToken(body.refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  } else {
    await prisma.refreshToken.updateMany({
      where: { userId: (request as AuthenticatedRequest).user.sub, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  return reply.code(204).send();
});

app.get("/me", { preHandler: authGuard }, async (request, reply) => {
  const user = await prisma.user.findUnique({
    where: { id: (request as AuthenticatedRequest).user.sub },
    select: { id: true, name: true, email: true, phone: true, role: true, avatarUrl: true },
  });
  if (!user)
    return reply.code(404).send(errorBody(request.id, "NOT_FOUND", "User tidak ditemukan"));
  return { data: user, error: null, meta: { requestId: request.id } };
});

app.setErrorHandler((error, request, reply) => {
  if (error instanceof ZodError) {
    return reply
      .code(400)
      .send(errorBody(request.id, "VALIDATION_ERROR", "Input tidak valid", error.flatten()));
  }
  request.log.error({ err: error }, "Unhandled auth-service error");
  return reply
    .code(500)
    .send(errorBody(request.id, "INTERNAL_ERROR", "Terjadi kesalahan internal"));
});

async function main() {
  outbox.start();
  broker.connectWithRetry().catch((error) => {
    app.log.error({ err: error }, "RabbitMQ unavailable; outbox will retry publishing");
  });
  await app.listen({ port: env.PORT, host: "0.0.0.0" });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "Shutting down auth-service");
    outbox.stop();
    await broker.close();
    await app.close();
    await prisma.$disconnect();
    await shutdownTracing();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
