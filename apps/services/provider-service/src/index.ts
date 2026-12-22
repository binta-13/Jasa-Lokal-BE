import "./tracing";
import Fastify from "fastify";
import { Prisma, PrismaClient, VerificationStatus } from "./generated/client";
import { env } from "./env";
import {
  createAuthGuard,
  createEventEnvelope,
  type AuthenticatedRequest,
} from "@jasakita/service-kit";
import {
  brokerMetrics,
  createMetrics,
  createRequestId,
  loggerOptions,
  outboxMetrics,
  registerMetrics,
  shutdownTracing,
} from "@jasakita/observability";
import { RabbitBroker } from "@jasakita/service-kit";
import { OutboxPublisher } from "@jasakita/service-kit";
import { registerReviewCreatedConsumer } from "./modules/provider/infrastructure/review-created.consumer";

const app = Fastify({
  logger: loggerOptions,
  requestIdHeader: "x-request-id",
  genReqId: createRequestId,
  bodyLimit: 1_048_576,
});
const service = "provider-service";
const metrics = createMetrics({ serviceName: service });
registerMetrics(app, metrics);
const prisma = new PrismaClient();
const broker = new RabbitBroker(env.MESSAGE_BROKER_URL, { metrics: brokerMetrics(metrics) });
const outbox = new OutboxPublisher(
  prisma,
  broker,
  env.OUTBOX_POLL_INTERVAL_MS,
  outboxMetrics(metrics),
);
const error = (code: string, message: string) => ({
  data: null,
  error: { code, message },
  meta: {},
});
const authGuard = createAuthGuard(env.JWT_SECRET);

app.get("/health", async () => ({ data: { status: "ok", service }, error: null, meta: {} }));
app.get("/ready", async (_request, reply) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { data: { status: "ready", service }, error: null, meta: {} };
  } catch {
    return reply.code(503).send(error("DATABASE_UNAVAILABLE", "Database belum siap"));
  }
});

app.post<{
  Body: { displayName: string; bio?: string; city: string; latitude?: number; longitude?: number };
}>("/apply", { preHandler: authGuard }, async (request, reply) => {
  const body = request.body;
  if (!body.displayName?.trim() || !body.city?.trim())
    return reply.code(400).send(error("VALIDATION_ERROR", "Nama tampilan dan kota wajib diisi"));
  if (
    body.latitude !== undefined &&
    (!Number.isFinite(body.latitude) || body.latitude < -90 || body.latitude > 90)
  ) {
    return reply.code(400).send(error("VALIDATION_ERROR", "Latitude tidak valid"));
  }
  if (
    body.longitude !== undefined &&
    (!Number.isFinite(body.longitude) || body.longitude < -180 || body.longitude > 180)
  ) {
    return reply.code(400).send(error("VALIDATION_ERROR", "Longitude tidak valid"));
  }
  try {
    const profile = await prisma.providerProfile.create({
      data: {
        userId: (request as AuthenticatedRequest).user.sub,
        displayName: body.displayName.trim(),
        bio: body.bio?.trim(),
        city: body.city.trim(),
        latitude: body.latitude,
        longitude: body.longitude,
      },
    });
    return reply.code(201).send({ data: profile, error: null, meta: { requestId: request.id } });
  } catch {
    return reply
      .code(409)
      .send(error("PROVIDER_PROFILE_EXISTS", "User sudah memiliki profil provider"));
  }
});

app.get("/me", { preHandler: authGuard }, async (request, reply) => {
  const profile = await prisma.providerProfile.findUnique({
    where: { userId: (request as AuthenticatedRequest).user.sub },
    include: { availability: true },
  });
  if (!profile)
    return reply.code(404).send(error("PROVIDER_NOT_FOUND", "Profil provider belum tersedia"));
  return { data: profile, error: null, meta: { requestId: request.id } };
});

app.patch<{
  Body: {
    displayName?: string;
    bio?: string;
    city?: string;
    latitude?: number;
    longitude?: number;
  };
}>("/me", { preHandler: authGuard }, async (request, reply) => {
  const body = request.body ?? {};
  const data: {
    displayName?: string;
    bio?: string | null;
    city?: string;
    latitude?: number | null;
    longitude?: number | null;
  } = {};

  if (body.displayName !== undefined) {
    if (!body.displayName.trim())
      return reply.code(400).send(error("VALIDATION_ERROR", "Nama tampilan wajib diisi"));
    data.displayName = body.displayName.trim();
  }
  if (body.bio !== undefined) data.bio = body.bio.trim() || null;
  if (body.city !== undefined) {
    if (!body.city.trim())
      return reply.code(400).send(error("VALIDATION_ERROR", "Kota wajib diisi"));
    data.city = body.city.trim();
  }
  if (body.latitude !== undefined) {
    if (!Number.isFinite(body.latitude) || body.latitude < -90 || body.latitude > 90) {
      return reply.code(400).send(error("VALIDATION_ERROR", "Latitude tidak valid"));
    }
    data.latitude = body.latitude;
  }
  if (body.longitude !== undefined) {
    if (!Number.isFinite(body.longitude) || body.longitude < -180 || body.longitude > 180) {
      return reply.code(400).send(error("VALIDATION_ERROR", "Longitude tidak valid"));
    }
    data.longitude = body.longitude;
  }

  try {
    const profile = await prisma.providerProfile.update({
      where: { userId: (request as AuthenticatedRequest).user.sub },
      data,
    });
    return { data: profile, error: null, meta: { requestId: request.id } };
  } catch {
    return reply.code(404).send(error("PROVIDER_NOT_FOUND", "Profil provider belum tersedia"));
  }
});

app.get<{ Params: { id: string } }>("/:id", async (request, reply) => {
  const profile = await prisma.providerProfile.findUnique({ where: { id: request.params.id } });
  if (!profile || profile.verificationStatus !== VerificationStatus.VERIFIED)
    return reply.code(404).send(error("PROVIDER_NOT_FOUND", "Provider tidak ditemukan"));
  return { data: profile, error: null, meta: { requestId: request.id } };
});

app.patch<{ Params: { id: string }; Body: { status: "VERIFIED" | "REJECTED"; reason?: string } }>(
  "/:id/verification",
  { preHandler: authGuard },
  async (request, reply) => {
    const claims = (request as AuthenticatedRequest).user;
    if (claims.role !== "ADMIN")
      return reply
        .code(403)
        .send(error("FORBIDDEN", "Hanya admin yang dapat memverifikasi provider"));

    const body = request.body;
    if (body.status !== "VERIFIED" && body.status !== "REJECTED") {
      return reply.code(400).send(error("VALIDATION_ERROR", "Status verifikasi tidak valid"));
    }
    if (body.status === "REJECTED" && !body.reason?.trim()) {
      return reply.code(400).send(error("VALIDATION_ERROR", "Alasan penolakan wajib diisi"));
    }

    const profile = await prisma.providerProfile.findUnique({ where: { id: request.params.id } });
    if (!profile)
      return reply.code(404).send(error("PROVIDER_NOT_FOUND", "Provider tidak ditemukan"));

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.providerProfile.update({
        where: { id: profile.id },
        data: { verificationStatus: body.status },
      });

      const event =
        body.status === "VERIFIED"
          ? createEventEnvelope({
              eventType: "provider.profile-approved.v1",
              producer: service,
              correlationId: request.id,
              data: {
                providerId: next.id,
                userId: next.userId,
                displayName: next.displayName,
                city: next.city,
                ratingAvg: Number(next.ratingAvg),
                ratingCount: next.ratingCount,
                approvedAt: next.updatedAt.toISOString(),
              },
            })
          : createEventEnvelope({
              eventType: "provider.profile-rejected.v1",
              producer: service,
              correlationId: request.id,
              data: {
                providerId: next.id,
                userId: next.userId,
                reason: body.reason!.trim(),
                rejectedAt: next.updatedAt.toISOString(),
              },
            });

      await tx.outboxEvent.create({
        data: {
          aggregateType: "ProviderProfile",
          aggregateId: next.id,
          eventType: event.eventType,
          payload: event as Prisma.InputJsonValue,
        },
      });

      return next;
    });

    return { data: updated, error: null, meta: { requestId: request.id } };
  },
);

app.put<{ Body: { dayOfWeek: number; startTime: string; endTime: string }[] }>(
  "/me/availability",
  { preHandler: authGuard },
  async (request, reply) => {
    const userId = (request as AuthenticatedRequest).user.sub;
    const profile = await prisma.providerProfile.findUnique({ where: { userId } });
    if (!profile)
      return reply.code(404).send(error("PROVIDER_NOT_FOUND", "Profil provider belum tersedia"));
    if (!Array.isArray(request.body))
      return reply.code(400).send(error("VALIDATION_ERROR", "Availability harus berupa array"));
    if (
      request.body.some(
        (slot) =>
          !slot ||
          !Number.isInteger(slot.dayOfWeek) ||
          slot.dayOfWeek < 0 ||
          slot.dayOfWeek > 6 ||
          !slot.startTime ||
          !slot.endTime ||
          slot.startTime >= slot.endTime,
      )
    )
      return reply.code(400).send(error("VALIDATION_ERROR", "Jadwal availability tidak valid"));
    await prisma.$transaction([
      prisma.availability.deleteMany({ where: { providerId: profile.id } }),
      prisma.availability.createMany({
        data: request.body.map((slot) => ({
          dayOfWeek: slot.dayOfWeek,
          startTime: slot.startTime,
          endTime: slot.endTime,
          providerId: profile.id,
        })),
      }),
    ]);
    return {
      data: await prisma.availability.findMany({
        where: { providerId: profile.id },
        orderBy: { dayOfWeek: "asc" },
      }),
      error: null,
      meta: { requestId: request.id },
    };
  },
);

async function main() {
  outbox.start();
  broker
    .connectWithRetry()
    .then(async () => {
      await registerReviewCreatedConsumer(broker, prisma, app.log);
      app.log.info("Provider review consumer connected");
    })
    .catch((err) => {
      app.log.error({ err }, "RabbitMQ unavailable; outbox will retry publishing");
    });
  await app.listen({ port: env.PORT, host: "0.0.0.0" });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "Shutting down provider-service");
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
