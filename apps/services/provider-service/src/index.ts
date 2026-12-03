import Fastify, { type FastifyRequest } from "fastify";
import { createHmac, timingSafeEqual } from "node:crypto";
import { PrismaClient, VerificationStatus } from "@prisma/client";

const app = Fastify({ logger: true });
const prisma = new PrismaClient();
const port = Number(process.env.PORT || 4102);
const service = "provider-service";
const jwtSecret = process.env.JWT_SECRET || "development-only-secret";
type Claims = { sub: string; role: string; exp: number };
type AuthRequest = FastifyRequest & { user: Claims };
const error = (code: string, message: string) => ({ data: null, error: { code, message }, meta: {} });

function verifyToken(token: string): Claims | null {
  const [header, payload, signature] = token.split(".");
  if (!header || !payload || !signature) return null;
  const expected = createHmac("sha256", jwtSecret).update(`${header}.${payload}`).digest();
  const actual = Buffer.from(signature, "base64url");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as Claims;
    return claims.exp > Math.floor(Date.now() / 1000) ? claims : null;
  } catch { return null; }
}

const authGuard = async (request: FastifyRequest, reply: { code: (status: number) => { send: (body: unknown) => unknown } }) => {
  const value = request.headers.authorization;
  const claims = value?.startsWith("Bearer ") ? verifyToken(value.slice(7)) : null;
  if (!claims) return reply.code(401).send(error("UNAUTHENTICATED", "Token tidak valid"));
  (request as AuthRequest).user = claims;
};

app.get("/health", async () => ({ data: { status: "ok", service }, error: null, meta: {} }));
app.get("/ready", async (_request, reply) => {
  try { await prisma.$queryRaw`SELECT 1`; return { data: { status: "ready", service }, error: null, meta: {} }; }
  catch { return reply.code(503).send(error("DATABASE_UNAVAILABLE", "Database belum siap")); }
});

app.post<{ Body: { displayName: string; bio?: string; city: string; latitude?: number; longitude?: number } }>("/apply", { preHandler: authGuard }, async (request, reply) => {
  const body = request.body;
  if (!body.displayName?.trim() || !body.city?.trim()) return reply.code(400).send(error("VALIDATION_ERROR", "Nama tampilan dan kota wajib diisi"));
  try {
    const profile = await prisma.providerProfile.create({ data: { userId: (request as AuthRequest).user.sub, displayName: body.displayName.trim(), bio: body.bio?.trim(), city: body.city.trim(), latitude: body.latitude, longitude: body.longitude } });
    return reply.code(201).send({ data: profile, error: null, meta: {} });
  } catch { return reply.code(409).send(error("PROVIDER_PROFILE_EXISTS", "User sudah memiliki profil provider")); }
});

app.get("/me", { preHandler: authGuard }, async (request, reply) => {
  const profile = await prisma.providerProfile.findUnique({ where: { userId: (request as AuthRequest).user.sub }, include: { availability: true } });
  if (!profile) return reply.code(404).send(error("PROVIDER_NOT_FOUND", "Profil provider belum tersedia"));
  return { data: profile, error: null, meta: {} };
});

app.patch<{ Body: { displayName?: string; bio?: string; city?: string; latitude?: number; longitude?: number } }>("/me", { preHandler: authGuard }, async (request, reply) => {
  try {
    const profile = await prisma.providerProfile.update({ where: { userId: (request as AuthRequest).user.sub }, data: request.body });
    return { data: profile, error: null, meta: {} };
  } catch { return reply.code(404).send(error("PROVIDER_NOT_FOUND", "Profil provider belum tersedia")); }
});

app.get<{ Params: { id: string } }>("/:id", async (request, reply) => {
  const profile = await prisma.providerProfile.findUnique({ where: { id: request.params.id } });
  if (!profile || profile.verificationStatus !== VerificationStatus.VERIFIED) return reply.code(404).send(error("PROVIDER_NOT_FOUND", "Provider tidak ditemukan"));
  return { data: profile, error: null, meta: {} };
});

app.put<{ Body: { dayOfWeek: number; startTime: string; endTime: string }[] }>("/me/availability", { preHandler: authGuard }, async (request, reply) => {
  const userId = (request as AuthRequest).user.sub;
  const profile = await prisma.providerProfile.findUnique({ where: { userId } });
  if (!profile) return reply.code(404).send(error("PROVIDER_NOT_FOUND", "Profil provider belum tersedia"));
  if (request.body.some((slot) => slot.dayOfWeek < 0 || slot.dayOfWeek > 6 || slot.startTime >= slot.endTime)) return reply.code(400).send(error("VALIDATION_ERROR", "Jadwal availability tidak valid"));
  await prisma.$transaction([prisma.availability.deleteMany({ where: { providerId: profile.id } }), prisma.availability.createMany({ data: request.body.map((slot) => ({ ...slot, providerId: profile.id })) })]);
  return { data: await prisma.availability.findMany({ where: { providerId: profile.id }, orderBy: { dayOfWeek: "asc" } }), error: null, meta: {} };
});

app.listen({ port, host: "0.0.0.0" }).catch((err) => { app.log.error(err); process.exit(1); });
