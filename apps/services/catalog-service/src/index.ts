import "./tracing";
import Fastify, { type FastifyRequest } from "fastify";
import { Prisma, PrismaClient, PriceType } from "./generated/client";
import { env } from "./env";
import { createEventEnvelope } from "@jasakita/service-kit";
import {
  createAuthGuard,
  CircuitBreaker,
  fetchJson,
  isUuid,
  UpstreamError,
  type AuthenticatedRequest,
} from "@jasakita/service-kit";
import {
  brokerMetrics,
  createMetrics,
  createRequestId,
  loggerOptions,
  outboxMetrics,
  recordCircuitState,
  registerMetrics,
  shutdownTracing,
} from "@jasakita/observability";
import { RabbitBroker } from "@jasakita/service-kit";
import { OutboxPublisher } from "@jasakita/service-kit";

const app = Fastify({
  logger: loggerOptions,
  requestIdHeader: "x-request-id",
  genReqId: createRequestId,
  bodyLimit: 1_048_576,
});
const serviceName = "catalog-service";
const metrics = createMetrics({ serviceName });
registerMetrics(app, metrics);
const prisma = new PrismaClient();
const broker = new RabbitBroker(env.MESSAGE_BROKER_URL, { metrics: brokerMetrics(metrics) });
const outbox = new OutboxPublisher(
  prisma,
  broker,
  env.OUTBOX_POLL_INTERVAL_MS,
  outboxMetrics(metrics),
);
const providerBreaker = new CircuitBreaker({
  name: "provider-service",
  cooldownMs: 15_000,
  onStateChange: (name, state) => recordCircuitState(metrics, name, state),
});
const error = (code: string, message: string) => ({
  data: null,
  error: { code, message },
  meta: {},
});
const authGuard = createAuthGuard(env.JWT_SECRET);
const badUuid = (request: any, reply: any, field = "id") =>
  reply.code(400).send({
    data: null,
    error: { code: "VALIDATION_ERROR", message: `${field} harus berupa UUID yang valid` },
    meta: { requestId: request.id },
  });

async function getMyProvider(request: FastifyRequest) {
  const authorization = request.headers.authorization ?? "";
  try {
    const response = await fetchJson<{ data: { id: string; verificationStatus: string } }>(
      `${env.PROVIDER_SERVICE_URL}/me`,
      { headers: { authorization }, requestId: request.id, breaker: providerBreaker },
    );
    return response.data;
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 404) return null;
    throw err;
  }
}

async function assertServiceOwner(request: FastifyRequest, serviceId: string) {
  const claims = (request as AuthenticatedRequest).user;
  const existing = await prisma.service.findUnique({ where: { id: serviceId } });
  if (!existing) throw new UpstreamError(404, "SERVICE_NOT_FOUND", "Layanan tidak ditemukan");
  if (claims.role === "ADMIN") return existing;
  const provider = await getMyProvider(request);
  if (!provider || provider.id !== existing.providerId) {
    throw new UpstreamError(403, "FORBIDDEN", "Tidak berhak mengubah layanan ini");
  }
  return existing;
}

async function emitServiceUpdated(
  tx: Prisma.TransactionClient,
  service: {
    id: string;
    providerId: string;
    categoryId: string;
    title: string;
    description: string;
    priceType: PriceType;
    price: Prisma.Decimal;
    isActive: boolean;
    updatedAt: Date;
  },
  action: "CREATED" | "UPDATED" | "DEACTIVATED",
  requestId: string,
) {
  const event = createEventEnvelope({
    eventType: "catalog.service-updated.v1",
    producer: serviceName,
    correlationId: requestId,
    data: {
      serviceId: service.id,
      providerId: service.providerId,
      categoryId: service.categoryId,
      title: service.title,
      description: service.description,
      priceType: service.priceType,
      price: Math.round(Number(service.price)),
      isActive: service.isActive,
      action,
      updatedAt: service.updatedAt.toISOString(),
    },
  });

  await tx.outboxEvent.create({
    data: {
      aggregateType: "Service",
      aggregateId: service.id,
      eventType: event.eventType,
      payload: event as Prisma.InputJsonValue,
    },
  });
}

app.get("/health", async () => ({
  data: { status: "ok", service: serviceName },
  error: null,
  meta: {},
}));
app.get("/ready", async (_request, reply) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { data: { status: "ready", service: serviceName }, error: null, meta: {} };
  } catch {
    return reply.code(503).send(error("DATABASE_UNAVAILABLE", "Database belum siap"));
  }
});

app.get("/categories", async () => ({
  data: await prisma.category.findMany({ orderBy: { name: "asc" } }),
  error: null,
  meta: {},
}));

app.post<{ Body: { name: string; slug: string; parentId?: string } }>(
  "/categories",
  { preHandler: authGuard },
  async (request, reply) => {
    if ((request as AuthenticatedRequest).user.role !== "ADMIN")
      return reply.code(403).send(error("FORBIDDEN", "Hanya admin yang dapat membuat kategori"));
    const { name, slug, parentId } = request.body;
    if (!name?.trim() || !slug?.trim())
      return reply.code(400).send(error("VALIDATION_ERROR", "Nama dan slug kategori wajib diisi"));
    if (parentId && !isUuid(parentId)) return badUuid(request, reply, "parentId");
    try {
      const category = await prisma.category.create({
        data: { name: name.trim(), slug: slug.trim().toLowerCase(), parentId },
      });
      return reply.code(201).send({ data: category, error: null, meta: { requestId: request.id } });
    } catch {
      return reply
        .code(409)
        .send(error("CATEGORY_ALREADY_EXISTS", "Slug kategori sudah digunakan"));
    }
  },
);

app.get<{ Querystring: { providerId?: string; categoryId?: string; q?: string } }>(
  "/services",
  async (request, reply) => {
    const { providerId, categoryId, q } = request.query;
    if (providerId && !isUuid(providerId)) return badUuid(request, reply, "providerId");
    if (categoryId && !isUuid(categoryId)) return badUuid(request, reply, "categoryId");
    const items = await prisma.service.findMany({
      where: {
        isActive: true,
        ...(providerId ? { providerId } : {}),
        ...(categoryId ? { categoryId } : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: "insensitive" } },
                { description: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
    });
    return { data: items, error: null, meta: { count: items.length } };
  },
);

app.get<{ Params: { id: string } }>("/services/:id", async (request, reply) => {
  if (!isUuid(request.params.id)) return badUuid(request, reply, "id");
  const item = await prisma.service.findUnique({ where: { id: request.params.id } });
  if (!item || !item.isActive)
    return reply.code(404).send(error("SERVICE_NOT_FOUND", "Layanan tidak ditemukan"));
  return { data: item, error: null, meta: {} };
});

app.get<{ Querystring: { includeInactive?: string } }>(
  "/services/mine",
  { preHandler: authGuard },
  async (request, reply) => {
    const provider = await getMyProvider(request);
    if (!provider)
      return reply.code(403).send(error("FORBIDDEN", "Profil provider belum tersedia"));
    const includeInactive = request.query.includeInactive === "true";
    const items = await prisma.service.findMany({
      where: { providerId: provider.id, ...(includeInactive ? {} : { isActive: true }) },
      orderBy: { createdAt: "desc" },
    });
    return { data: items, error: null, meta: { count: items.length, requestId: request.id } };
  },
);

app.post<{
  Body: {
    categoryId: string;
    title: string;
    description: string;
    priceType: PriceType;
    price: number;
  };
}>("/services", { preHandler: authGuard }, async (request, reply) => {
  const claims = (request as AuthenticatedRequest).user;
  const provider = claims.role === "ADMIN" ? null : await getMyProvider(request);
  if (claims.role !== "ADMIN" && !provider)
    return reply.code(403).send(error("FORBIDDEN", "Profil provider belum tersedia"));
  if (provider && provider.verificationStatus !== "VERIFIED")
    return reply
      .code(403)
      .send(error("FORBIDDEN", "Provider harus terverifikasi sebelum membuat layanan"));

  const body = request.body;
  if (
    !body.categoryId ||
    !body.title?.trim() ||
    !body.description?.trim() ||
    !Object.values(PriceType).includes(body.priceType) ||
    !Number.isFinite(body.price) ||
    body.price <= 0
  ) {
    return reply.code(400).send(error("VALIDATION_ERROR", "Data layanan tidak valid"));
  }
  if (!provider)
    return reply
      .code(400)
      .send(error("VALIDATION_ERROR", "Admin harus membuat layanan melalui akun provider"));

  try {
    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.service.create({
        data: {
          providerId: provider.id,
          categoryId: body.categoryId,
          title: body.title.trim(),
          description: body.description.trim(),
          priceType: body.priceType,
          price: body.price,
        },
      });
      await emitServiceUpdated(tx, created, "CREATED", request.id);
      return created;
    });
    return reply.code(201).send({ data: item, error: null, meta: { requestId: request.id } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
      return reply.code(400).send(error("VALIDATION_ERROR", "Kategori tidak ditemukan"));
    }
    throw err;
  }
});

app.patch<{
  Params: { id: string };
  Body: { title?: string; description?: string; price?: number; isActive?: boolean };
}>("/services/:id", { preHandler: authGuard }, async (request, reply) => {
  if (!isUuid(request.params.id)) return badUuid(request, reply, "id");
  const existing = await assertServiceOwner(request, request.params.id);
  const body = request.body;
  if (body.price !== undefined && (!Number.isFinite(body.price) || body.price <= 0)) {
    return reply.code(400).send(error("VALIDATION_ERROR", "Harga tidak valid"));
  }

  const item = await prisma.$transaction(async (tx) => {
    const updated = await tx.service.update({
      where: { id: existing.id },
      data: {
        ...(body.title !== undefined ? { title: body.title.trim() } : {}),
        ...(body.description !== undefined ? { description: body.description.trim() } : {}),
        ...(body.price !== undefined ? { price: body.price } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      },
    });
    await emitServiceUpdated(
      tx,
      updated,
      body.isActive === false ? "DEACTIVATED" : "UPDATED",
      request.id,
    );
    return updated;
  });

  return { data: item, error: null, meta: { requestId: request.id } };
});

app.delete<{ Params: { id: string } }>(
  "/services/:id",
  { preHandler: authGuard },
  async (request, reply) => {
    if (!isUuid(request.params.id)) return badUuid(request, reply, "id");
    const existing = await assertServiceOwner(request, request.params.id);
    await prisma.$transaction(async (tx) => {
      const updated = await tx.service.update({
        where: { id: existing.id },
        data: { isActive: false },
      });
      await emitServiceUpdated(tx, updated, "DEACTIVATED", request.id);
    });
    return reply.code(204).send();
  },
);

app.setErrorHandler((err, request, reply) => {
  if (err instanceof UpstreamError) {
    const code = err.status === 404 ? "NOT_FOUND" : err.status === 403 ? "FORBIDDEN" : err.code;
    return reply
      .code(err.status)
      .send({ ...error(code, err.message), meta: { requestId: request.id } });
  }
  request.log.error({ err }, "Unhandled catalog-service error");
  return reply.code(500).send({
    ...error("INTERNAL_ERROR", "Terjadi kesalahan internal"),
    meta: { requestId: request.id },
  });
});

async function main() {
  outbox.start();
  broker.connectWithRetry().catch((err) => {
    app.log.error({ err }, "RabbitMQ unavailable; outbox will retry publishing");
  });
  await app.listen({ port: env.PORT, host: "0.0.0.0" });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "Shutting down catalog-service");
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

main().catch((err) => {
  app.log.error(err);
  process.exit(1);
});
