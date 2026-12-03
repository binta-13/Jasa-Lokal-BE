import Fastify, { type FastifyRequest } from "fastify";
import { PrismaClient } from "@prisma/client";
import { hashPassword, verifyPassword } from "./auth/password";
import { signAccessToken, verifyAccessToken } from "./auth/jwt";

const app = Fastify({ logger: true });
const prisma = new PrismaClient();
const port = Number(process.env.PORT || 4101);
const jwtSecret = process.env.JWT_SECRET || "development-only-secret";
const ttl = 60 * 15;
type Claims = { sub: string; role: string; exp: number };
type AuthRequest = FastifyRequest & { user: Claims };

const responseError = (code: string, message: string) => ({ data: null, error: { code, message }, meta: {} });
const authGuard = async (request: FastifyRequest, reply: { code: (status: number) => { send: (body: unknown) => unknown } }) => {
  const value = request.headers.authorization;
  const token = value?.startsWith("Bearer ") ? value.slice(7) : undefined;
  const claims = token ? verifyAccessToken(token, jwtSecret) : null;
  if (!claims) return reply.code(401).send(responseError("UNAUTHENTICATED", "Token tidak valid"));
  (request as AuthRequest).user = claims;
};

app.get("/health", async () => ({ data: { status: "ok", service: "auth-service" }, error: null, meta: {} }));
app.get("/ready", async (_request, reply) => {
  try { await prisma.$queryRaw`SELECT 1`; return { data: { status: "ready", service: "auth-service" }, error: null, meta: {} }; }
  catch { return reply.code(503).send(responseError("DATABASE_UNAVAILABLE", "Database belum siap")); }
});

app.post<{ Body: { name: string; email: string; password: string; phone?: string } }>("/register", async (request, reply) => {
  const { name, email, password, phone } = request.body;
  if (!name?.trim() || !email?.includes("@") || password?.length < 8) return reply.code(400).send(responseError("VALIDATION_ERROR", "Nama, email valid, dan password minimal 8 karakter wajib diisi"));
  const normalizedEmail = email.trim().toLowerCase();
  if (await prisma.user.findUnique({ where: { email: normalizedEmail } })) return reply.code(409).send(responseError("EMAIL_ALREADY_REGISTERED", "Email sudah terdaftar"));
  const user = await prisma.user.create({ data: { name: name.trim(), email: normalizedEmail, phone, passwordHash: await hashPassword(password) } });
  const accessToken = signAccessToken({ sub: user.id, role: user.role, exp: Math.floor(Date.now() / 1000) + ttl }, jwtSecret);
  return reply.code(201).send({ data: { user: { id: user.id, name: user.name, email: user.email, role: user.role }, accessToken }, error: null, meta: {} });
});

app.post<{ Body: { email: string; password: string } }>("/login", async (request, reply) => {
  const user = await prisma.user.findUnique({ where: { email: request.body.email.trim().toLowerCase() } });
  if (!user || !(await verifyPassword(request.body.password, user.passwordHash))) return reply.code(401).send(responseError("INVALID_CREDENTIALS", "Email atau password salah"));
  const accessToken = signAccessToken({ sub: user.id, role: user.role, exp: Math.floor(Date.now() / 1000) + ttl }, jwtSecret);
  return { data: { user: { id: user.id, name: user.name, email: user.email, role: user.role }, accessToken }, error: null, meta: {} };
});

app.get("/me", { preHandler: authGuard }, async (request, reply) => {
  const user = await prisma.user.findUnique({ where: { id: (request as AuthRequest).user.sub }, select: { id: true, name: true, email: true, phone: true, role: true, avatarUrl: true } });
  if (!user) return reply.code(404).send(responseError("USER_NOT_FOUND", "User tidak ditemukan"));
  return { data: user, error: null, meta: {} };
});

app.listen({ port, host: "0.0.0.0" }).catch((error) => { app.log.error(error); process.exit(1); });
