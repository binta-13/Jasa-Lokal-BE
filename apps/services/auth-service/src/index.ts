import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cookie from "@fastify/cookie";
import { PrismaClient } from "@prisma/client";
import { hashPassword, verifyPassword } from "./auth/password";
import { signAccessToken, verifyAccessToken } from "./auth/jwt";
import { ACCESS_COOKIE, REFRESH_COOKIE, clearAuthCookies, setAuthCookies } from "./auth/cookies";
import { generateRefreshToken, hashRefreshToken } from "./auth/refresh-token";

const app = Fastify({ logger: true });
const prisma = new PrismaClient();
const port = Number(process.env.PORT || 4101);
const jwtSecret = process.env.JWT_SECRET || "development-only-secret";
const accessTtl = 60 * 15;
const refreshTtl = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 7) * 24 * 60 * 60;
type Claims = { sub: string; role: string; exp: number };
type AuthRequest = FastifyRequest & { user: Claims };
type SessionUser = { id: string; name: string; email: string; role: string };

app.register(cookie);

const responseError = (code: string, message: string) => ({ data: null, error: { code, message }, meta: {} });
const publicUser = (user: SessionUser) => ({ id: user.id, name: user.name, email: user.email, role: user.role });

// Access token dibaca dari httpOnly cookie. Header Bearer tetap diterima untuk klien non-browser
// (service-to-service, Postman), tetapi frontend tidak pernah memegang token.
const readAccessToken = (request: FastifyRequest) => {
  const header = request.headers.authorization;
  return request.cookies[ACCESS_COOKIE] || (header?.startsWith("Bearer ") ? header.slice(7) : undefined);
};

const authGuard = async (request: FastifyRequest, reply: FastifyReply) => {
  const token = readAccessToken(request);
  const claims = token ? verifyAccessToken(token, jwtSecret) : null;
  if (!claims) return reply.code(401).send(responseError("UNAUTHENTICATED", "Token tidak valid"));
  (request as AuthRequest).user = claims;
};

// Buat access token + refresh token baru dan pasang keduanya sebagai httpOnly cookie.
async function startSession(reply: FastifyReply, user: SessionUser, replaces?: string) {
  const refreshToken = generateRefreshToken();
  const expiresAt = new Date(Date.now() + refreshTtl * 1000);
  if (replaces) {
    // Rotasi: token lama hanya boleh dipakai sekali. updateMany bersyarat mencegah race dua refresh paralel.
    const rotated = await prisma.$transaction(async (tx) => {
      const revoked = await tx.refreshToken.updateMany({ where: { id: replaces, revokedAt: null }, data: { revokedAt: new Date() } });
      if (revoked.count === 0) return false;
      const next = await tx.refreshToken.create({ data: { userId: user.id, tokenHash: hashRefreshToken(refreshToken), expiresAt } });
      await tx.refreshToken.update({ where: { id: replaces }, data: { replacedById: next.id } });
      return true;
    });
    if (!rotated) return false;
  } else {
    await prisma.refreshToken.create({ data: { userId: user.id, tokenHash: hashRefreshToken(refreshToken), expiresAt } });
  }
  const accessToken = signAccessToken({ sub: user.id, role: user.role, exp: Math.floor(Date.now() / 1000) + accessTtl }, jwtSecret);
  setAuthCookies(reply, { accessToken, accessTtl, refreshToken, refreshTtl });
  return true;
}

app.get("/health", async () => ({ data: { status: "ok", service: "auth-service" }, error: null, meta: {} }));
app.get("/ready", async (_request, reply) => {
  try { await prisma.$queryRaw`SELECT 1`; return { data: { status: "ready", service: "auth-service" }, error: null, meta: {} }; }
  catch { return reply.code(503).send(responseError("DATABASE_UNAVAILABLE", "Database belum siap")); }
});

app.post<{ Body: { name: string; email: string; password: string; phone?: string } }>("/register", async (request, reply) => {
  const { name, email, password, phone } = request.body ?? {};
  if (!name?.trim() || !email?.includes("@") || !password || password.length < 8) return reply.code(400).send(responseError("VALIDATION_ERROR", "Nama, email valid, dan password minimal 8 karakter wajib diisi"));
  const normalizedEmail = email.trim().toLowerCase();
  if (await prisma.user.findUnique({ where: { email: normalizedEmail } })) return reply.code(409).send(responseError("EMAIL_ALREADY_REGISTERED", "Email sudah terdaftar"));
  const user = await prisma.user.create({ data: { name: name.trim(), email: normalizedEmail, phone, passwordHash: await hashPassword(password) } });
  await startSession(reply, user);
  return reply.code(201).send({ data: { user: publicUser(user) }, error: null, meta: {} });
});

app.post<{ Body: { email: string; password: string } }>("/login", async (request, reply) => {
  const { email, password } = request.body ?? {};
  if (!email || !password) return reply.code(400).send(responseError("VALIDATION_ERROR", "Email dan password wajib diisi"));
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user || !(await verifyPassword(password, user.passwordHash))) return reply.code(401).send(responseError("INVALID_CREDENTIALS", "Email atau password salah"));
  await startSession(reply, user);
  return { data: { user: publicUser(user) }, error: null, meta: {} };
});

app.post("/refresh", async (request, reply) => {
  const presented = request.cookies[REFRESH_COOKIE];
  const stored = presented ? await prisma.refreshToken.findUnique({ where: { tokenHash: hashRefreshToken(presented) }, include: { user: true } }) : null;
  const reject = (code: string, message: string) => { clearAuthCookies(reply); return reply.code(401).send(responseError(code, message)); };

  if (!stored) return reject("INVALID_REFRESH_TOKEN", "Sesi tidak valid, silakan login kembali");
  if (stored.revokedAt) {
    // Token yang sudah dirotasi dipakai lagi: kemungkinan dicuri. Cabut semua sesi aktif user ini.
    await prisma.refreshToken.updateMany({ where: { userId: stored.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    request.log.warn({ userId: stored.userId }, "Refresh token reuse detected, all sessions revoked");
    return reject("REFRESH_TOKEN_REUSED", "Sesi tidak valid, silakan login kembali");
  }
  if (stored.expiresAt <= new Date()) return reject("REFRESH_TOKEN_EXPIRED", "Sesi berakhir, silakan login kembali");

  if (!(await startSession(reply, stored.user, stored.id))) return reject("INVALID_REFRESH_TOKEN", "Sesi tidak valid, silakan login kembali");
  return { data: { user: publicUser(stored.user) }, error: null, meta: {} };
});

app.post("/logout", async (request, reply) => {
  const presented = request.cookies[REFRESH_COOKIE];
  if (presented) await prisma.refreshToken.updateMany({ where: { tokenHash: hashRefreshToken(presented), revokedAt: null }, data: { revokedAt: new Date() } });
  clearAuthCookies(reply);
  return reply.code(204).send();
});

app.get("/me", { preHandler: authGuard }, async (request, reply) => {
  const user = await prisma.user.findUnique({ where: { id: (request as AuthRequest).user.sub }, select: { id: true, name: true, email: true, phone: true, role: true, avatarUrl: true } });
  if (!user) return reply.code(404).send(responseError("USER_NOT_FOUND", "User tidak ditemukan"));
  return { data: user, error: null, meta: {} };
});

app.listen({ port, host: "0.0.0.0" }).catch((error) => { app.log.error(error); process.exit(1); });
