import Fastify, { type FastifyRequest } from "fastify";
import { createHmac, timingSafeEqual } from "node:crypto";
import cookie from "@fastify/cookie";
import { PrismaClient, VerificationStatus } from "@prisma/client";

const app = Fastify({ logger: true });
const prisma = new PrismaClient();
const port = Number(process.env.PORT || 4102);
const service = "provider-service";
const catalogServiceUrl = (process.env.CATALOG_SERVICE_URL || "http://localhost:4103").replace(/\/$/, "");
const MAX_CATEGORIES = 10;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const jwtSecret = process.env.JWT_SECRET || "development-only-secret";
type Claims = { sub: string; role: string; exp: number };
type AuthRequest = FastifyRequest & { user: Claims };
// Nama cookie harus sama dengan ACCESS_COOKIE di auth-service.
const ACCESS_COOKIE = "jk_access_token";
app.register(cookie);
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
  const token = request.cookies[ACCESS_COOKIE] || (value?.startsWith("Bearer ") ? value.slice(7) : undefined);
  const claims = token ? verifyToken(token) : null;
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

type CategoryRef = { id: string; name: string; slug: string };
const categorySelect = { categoryId: true, categoryName: true, categorySlug: true } as const;
const toCategoryRefs = (rows: { categoryId: string; categoryName: string; categorySlug: string }[]): CategoryRef[] =>
  rows.map((row) => ({ id: row.categoryId, name: row.categoryName, slug: row.categorySlug })).sort((a, b) => a.name.localeCompare(b.name));

// Ambil kategori dari catalog-service (pemilik data kategori). null = catalog tidak bisa dihubungi.
async function fetchCatalogCategories(requestId: string): Promise<CategoryRef[] | null> {
  try {
    const response = await fetch(`${catalogServiceUrl}/categories`, { headers: { "x-request-id": requestId }, signal: AbortSignal.timeout(2000) /* < timeout gateway 3s */ });
    if (!response.ok) return null;
    const body = (await response.json()) as { data: CategoryRef[] };
    return body.data;
  } catch { return null; }
}

app.get("/me", { preHandler: authGuard }, async (request, reply) => {
  const profile = await prisma.providerProfile.findUnique({ where: { userId: (request as AuthRequest).user.sub }, include: { availability: true, categories: { select: categorySelect } } });
  if (!profile) return reply.code(404).send(error("PROVIDER_NOT_FOUND", "Profil provider belum tersedia"));
  return { data: { ...profile, categories: toCategoryRefs(profile.categories) }, error: null, meta: {} };
});

// Set kategori layanan provider (mengganti seluruh daftar). Body: { categoryIds: string[] }
app.put<{ Body: { categoryIds: string[] } }>("/me/categories", { preHandler: authGuard }, async (request, reply) => {
  const profile = await prisma.providerProfile.findUnique({ where: { userId: (request as AuthRequest).user.sub } });
  if (!profile) return reply.code(404).send(error("PROVIDER_NOT_FOUND", "Profil provider belum tersedia"));

  const categoryIds = request.body?.categoryIds;
  if (!Array.isArray(categoryIds) || categoryIds.some((id) => typeof id !== "string" || !uuidPattern.test(id))) {
    return reply.code(400).send(error("VALIDATION_ERROR", "categoryIds wajib berupa array UUID"));
  }
  const uniqueIds = [...new Set(categoryIds.map((id) => id.toLowerCase()))];
  if (uniqueIds.length > MAX_CATEGORIES) return reply.code(400).send(error("VALIDATION_ERROR", `Maksimal ${MAX_CATEGORIES} kategori`));

  let selected: CategoryRef[] = [];
  if (uniqueIds.length) {
    const catalog = await fetchCatalogCategories(request.id);
    if (!catalog) return reply.code(503).send(error("CATALOG_UNAVAILABLE", "Data kategori sedang tidak tersedia"));
    const byId = new Map(catalog.map((category) => [category.id.toLowerCase(), category]));
    const unknown = uniqueIds.filter((id) => !byId.has(id));
    if (unknown.length) return reply.code(400).send({ ...error("CATEGORY_NOT_FOUND", "Sebagian kategori tidak ditemukan"), meta: { unknownCategoryIds: unknown } });
    selected = uniqueIds.map((id) => byId.get(id)!);
  }

  await prisma.$transaction([
    prisma.providerCategory.deleteMany({ where: { providerId: profile.id } }),
    prisma.providerCategory.createMany({ data: selected.map((category) => ({ providerId: profile.id, categoryId: category.id, categoryName: category.name, categorySlug: category.slug })) }),
  ]);
  const rows = await prisma.providerCategory.findMany({ where: { providerId: profile.id }, select: categorySelect });
  return { data: toCategoryRefs(rows), error: null, meta: {} };
});

// Kategori yang memiliki provider VERIFIED, beserta jumlah providernya (publik).
app.get("/categories", async () => {
  const groups = await prisma.providerCategory.groupBy({
    by: ["categoryId", "categoryName", "categorySlug"],
    where: { provider: { verificationStatus: VerificationStatus.VERIFIED } },
    _count: { providerId: true },
  });
  const data = groups
    .map((group) => ({ id: group.categoryId, name: group.categoryName, slug: group.categorySlug, providerCount: group._count.providerId }))
    .sort((a, b) => b.providerCount - a.providerCount || a.name.localeCompare(b.name));
  return { data, error: null, meta: { count: data.length } };
});

app.patch<{ Body: { displayName?: string; bio?: string; city?: string; latitude?: number; longitude?: number } }>("/me", { preHandler: authGuard }, async (request, reply) => {
  try {
    const profile = await prisma.providerProfile.update({ where: { userId: (request as AuthRequest).user.sub }, data: request.body });
    return { data: profile, error: null, meta: {} };
  } catch { return reply.code(404).send(error("PROVIDER_NOT_FOUND", "Profil provider belum tersedia")); }
});

// Daftar provider publik: hanya yang VERIFIED, tanpa login.
// Query: city, q (nama/bio), category (slug), categoryId, sort (rating|newest), page (mulai 1), limit (maks 50).
const publicProviderFields = { id: true, displayName: true, bio: true, city: true, latitude: true, longitude: true, ratingAvg: true, ratingCount: true, createdAt: true, categories: { select: categorySelect } } as const;

app.get<{ Querystring: { city?: string; q?: string; category?: string; categoryId?: string; sort?: string; page?: string; limit?: string } }>("/", async (request, reply) => {
  const { city, q, category, categoryId, sort = "rating" } = request.query;
  const page = Number(request.query.page ?? 1);
  const limit = Number(request.query.limit ?? 20);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 50 || !["rating", "newest"].includes(sort)) {
    return reply.code(400).send(error("VALIDATION_ERROR", "page minimal 1, limit 1-50, sort rating|newest"));
  }
  if (categoryId && !uuidPattern.test(categoryId)) return reply.code(400).send(error("VALIDATION_ERROR", "categoryId harus UUID"));
  const where = {
    verificationStatus: VerificationStatus.VERIFIED,
    ...(city?.trim() ? { city: { contains: city.trim(), mode: "insensitive" as const } } : {}),
    ...(q?.trim() ? { OR: [{ displayName: { contains: q.trim(), mode: "insensitive" as const } }, { bio: { contains: q.trim(), mode: "insensitive" as const } }] } : {}),
    ...(categoryId ? { categories: { some: { categoryId } } } : category?.trim() ? { categories: { some: { categorySlug: category.trim().toLowerCase() } } } : {}),
  };
  const orderBy = sort === "newest"
    ? [{ createdAt: "desc" as const }]
    : [{ ratingAvg: "desc" as const }, { ratingCount: "desc" as const }, { createdAt: "desc" as const }];
  const [items, total] = await prisma.$transaction([
    prisma.providerProfile.findMany({ where, orderBy, select: publicProviderFields, skip: (page - 1) * limit, take: limit }),
    prisma.providerProfile.count({ where }),
  ]);
  const data = items.map((item) => ({ ...item, categories: toCategoryRefs(item.categories) }));
  return { data, error: null, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
});

app.get<{ Params: { id: string } }>("/:id", async (request, reply) => {
  if (!uuidPattern.test(request.params.id)) return reply.code(404).send(error("PROVIDER_NOT_FOUND", "Provider tidak ditemukan"));
  const profile = await prisma.providerProfile.findUnique({ where: { id: request.params.id }, include: { categories: { select: categorySelect } } });
  if (!profile || profile.verificationStatus !== VerificationStatus.VERIFIED) return reply.code(404).send(error("PROVIDER_NOT_FOUND", "Provider tidak ditemukan"));
  return { data: { ...profile, categories: toCategoryRefs(profile.categories) }, error: null, meta: {} };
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
