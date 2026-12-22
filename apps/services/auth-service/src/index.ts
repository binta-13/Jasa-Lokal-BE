import "./tracing";
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { ZodError } from "zod";
import cookie from "@fastify/cookie";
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
import { ACCESS_COOKIE, REFRESH_COOKIE, clearAuthCookies, setAuthCookies } from "./auth/cookies";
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

app.register(cookie);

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

type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: "USER" | "ADMIN";
  avatarUrl: string | null;
};

function publicUser(user: SessionUser) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    avatarUrl: user.avatarUrl,
  };
}

function sessionPayload(user: SessionUser) {
  const accessToken = signAccessToken(
    {
      sub: user.id,
      role: user.role,
      exp: Math.floor(Date.now() / 1000) + env.ACCESS_TOKEN_TTL_SECONDS,
    },
    env.JWT_SECRET,
  );
  return { user: publicUser(user), accessToken, expiresIn: env.ACCESS_TOKEN_TTL_SECONDS };
}

async function issueRefreshToken(userId: string) {
  const refreshToken = createRefreshToken();
  const tokenHash = hashRefreshToken(refreshToken);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({ data: { userId, tokenHash, expiresAt } });
  return refreshToken;
}

async function startSession(reply: import("fastify").FastifyReply, user: SessionUser, replaces?: string) {
  const refreshToken = createRefreshToken();
  const tokenHash = hashRefreshToken(refreshToken);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  if (replaces) {
    const rotated = await prisma.\(async (tx) => {
      const revoked = await tx.refreshToken.updateMany({
        where: { id: replaces, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (revoked.count === 0) return false;
      const next = await tx.refreshToken.create({ data: { userId: user.id, tokenHash, expiresAt } });
      await tx.refreshToken.update({ where: { id: replaces }, data: { replacedById: next.id } });
      return true;
    });
    if (!rotated) return null;
  } else {
    await prisma.refreshToken.create({ data: { userId: user.id, tokenHash, expiresAt } });
  }

  const payload = sessionPayload(user);
  setAuthCookies(reply, {
    accessToken: payload.accessToken,
    accessTtl: env.ACCESS_TOKEN_TTL_SECONDS,
    refreshToken,
    refreshTtl: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60,
  });
  return payload;
}

function clearSession(reply: import("fastify").FastifyReply) {
  clearAuthCookies(reply);
}

app.get("/health", async () => ({
  data: { status: "ok", service: "auth-service" },
  error: null,
  meta: {},
}));

app.get("/ready", async (_request, reply) => {
  try {
    await prisma.\\SELECT 1\;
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

    const result = await prisma.\(async (tx) => {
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

      return { conflict: false as const, user };
    });

    if (result.conflict) {
      return reply
        .code(409)
        .send(errorBody(request.id, "EMAIL_ALREADY_REGISTERED", "Email sudah terdaftar"));
    }

    const payload = await startSession(reply, result.user);
    if (!payload) {
      return reply.code(500).send(errorBody(request.id, "SESSION_CREATE_FAILED", "Gagal membuat sesi"));
    }

    return reply.code(201).send({
      data: { user: payload.user, expiresIn: payload.expiresIn },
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

    const payload = await startSession(reply, user);
    if (!payload) {
      return reply.code(500).send(errorBody(request.id, "SESSION_CREATE_FAILED", "Gagal membuat sesi"));
    }
    return reply.send({
      data: { user: payload.user, expiresIn: payload.expiresIn },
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
    const body = refreshRequestSchema.safeParse(request.body ?? {});
    const presented = (request.cookies as Record<string, string | undefined>)[REFRESH_COOKIE] || (body.success ? body.data.refreshToken : undefined);
    if (!presented) {
      clearSession(reply);
      return reply.code(401).send(errorBody(request.id, "UNAUTHENTICATED", "Refresh token tidak valid"));
    }

    const tokenHash = hashRefreshToken(presented);
    const record = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    const reject = (code: string, message: string) => {
      clearSession(reply);
      return reply.code(401).send(errorBody(request.id, code, message));
    };

    if (!record) return reject("INVALID_REFRESH_TOKEN", "Sesi tidak valid, silakan login kembali");
    if (record.revokedAt) {
      await prisma.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      request.log.warn({ userId: record.userId }, "Refresh token reuse detected, all sessions revoked");
      return reject("REFRESH_TOKEN_REUSED", "Sesi tidak valid, silakan login kembali");
    }
    if (record.expiresAt.getTime() <= Date.now()) {
      return reject("REFRESH_TOKEN_EXPIRED", "Sesi berakhir, silakan login kembali");
    }

    const payload = await startSession(reply, record.user, record.id);
    if (!payload) return reject("INVALID_REFRESH_TOKEN", "Sesi tidak valid, silakan login kembali");

    return reply.send({
      data: { user: payload.user, expiresIn: payload.expiresIn },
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

app.post("/logout", async (request, reply) => {
  const body = request.body as { refreshToken?: string } | undefined;
  const presented = (request.cookies as Record<string, string | undefined>)[REFRESH_COOKIE] || body?.refreshToken;
  if (presented) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash: hashRefreshToken(presented), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  clearSession(reply);
  return reply.code(204).send();
});

const authGuardWithCookie: typeof authGuard = async (request, reply) => {
  const cookieToken = (request.cookies as Record<string, string | undefined>)[ACCESS_COOKIE];
  if (cookieToken && !request.headers.authorization) {
    request.headers.authorization = \Bearer \\;
  }
  return authGuard(request, reply);
};

app.get("/me", { preHandler: authGuardWithCookie }, async (request, reply) => {
  const user = await prisma.user.findUnique({
    where: { id: (request as AuthenticatedRequest).user.sub },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      avatarUrl: true,
      createdAt: true,
    },
  });

  if (!user) {
    return reply.code(404).send(errorBody(request.id, "USER_NOT_FOUND", "User tidak ditemukan"));
  }

  return reply.send({ data: user, error: null, meta: { requestId: request.id } });
});

app.setErrorHandler((error, request, reply) => {
  request.log.error({ err: error }, "Unhandled auth-service error");
  return reply
    .code(500)
    .send(errorBody(request.id, "INTERNAL_ERROR", "Terjadi kesalahan internal"));
});

async function shutdown(signal: string) {
  app.log.info({ signal }, "Shutting down auth-service");
  outbox.stop();
  await app.close();
  await broker.close();
  await prisma.\();
  await shutdownTracing();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

async function start() {
  await broker.connect();
  outbox.start();
  await app.listen({ port: env.PORT, host: "0.0.0.0" });
}

start().catch(async (error) => {
  app.log.error(error);
  await prisma.\();
  process.exit(1);
});
