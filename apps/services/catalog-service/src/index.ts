import Fastify from "fastify";
import { PrismaClient, PriceType } from "@prisma/client";

const app = Fastify({ logger: true });
const prisma = new PrismaClient();
const port = Number(process.env.PORT || 4103);
const service = "catalog-service";
const error = (code: string, message: string) => ({ data: null, error: { code, message }, meta: {} });

app.get("/health", async () => ({ data: { status: "ok", service }, error: null, meta: {} }));
app.get("/ready", async (_request, reply) => {
  try { await prisma.$queryRaw`SELECT 1`; return { data: { status: "ready", service }, error: null, meta: {} }; }
  catch { return reply.code(503).send(error("DATABASE_UNAVAILABLE", "Database belum siap")); }
});
app.get("/categories", async () => ({ data: await prisma.category.findMany({ orderBy: { name: "asc" } }), error: null, meta: {} }));

app.post<{ Body: { name: string; slug: string; parentId?: string } }>("/categories", async (request, reply) => {
  const { name, slug, parentId } = request.body;
  if (!name?.trim() || !slug?.trim()) return reply.code(400).send(error("VALIDATION_ERROR", "Nama dan slug kategori wajib diisi"));
  try {
    const category = await prisma.category.create({ data: { name: name.trim(), slug: slug.trim().toLowerCase(), parentId } });
    return reply.code(201).send({ data: category, error: null, meta: {} });
  } catch { return reply.code(409).send(error("CATEGORY_ALREADY_EXISTS", "Slug kategori sudah digunakan")); }
});

app.get<{ Querystring: { providerId?: string; categoryId?: string; q?: string } }>("/services", async (request) => {
  const { providerId, categoryId, q } = request.query;
  const items = await prisma.service.findMany({
    where: { isActive: true, ...(providerId ? { providerId } : {}), ...(categoryId ? { categoryId } : {}), ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { description: { contains: q, mode: "insensitive" } }] } : {}) },
    orderBy: { createdAt: "desc" },
  });
  return { data: items, error: null, meta: { count: items.length } };
});

app.get<{ Params: { id: string } }>("/services/:id", async (request, reply) => {
  const item = await prisma.service.findUnique({ where: { id: request.params.id } });
  if (!item || !item.isActive) return reply.code(404).send(error("SERVICE_NOT_FOUND", "Layanan tidak ditemukan"));
  return { data: item, error: null, meta: {} };
});

app.post<{ Body: { providerId: string; categoryId: string; title: string; description: string; priceType: PriceType; price: number } }>("/services", async (request, reply) => {
  const body = request.body;
  if (!body.providerId || !body.categoryId || !body.title?.trim() || !body.description?.trim() || !Object.values(PriceType).includes(body.priceType) || !Number.isFinite(body.price) || body.price <= 0) return reply.code(400).send(error("VALIDATION_ERROR", "Data layanan tidak valid"));
  const item = await prisma.service.create({ data: { providerId: body.providerId, categoryId: body.categoryId, title: body.title.trim(), description: body.description.trim(), priceType: body.priceType, price: body.price } });
  return reply.code(201).send({ data: item, error: null, meta: {} });
});

app.patch<{ Params: { id: string }; Body: { title?: string; description?: string; price?: number; isActive?: boolean } }>("/services/:id", async (request, reply) => {
  try { return { data: await prisma.service.update({ where: { id: request.params.id }, data: request.body }), error: null, meta: {} }; }
  catch { return reply.code(404).send(error("SERVICE_NOT_FOUND", "Layanan tidak ditemukan")); }
});

app.delete<{ Params: { id: string } }>("/services/:id", async (request, reply) => {
  try { await prisma.service.update({ where: { id: request.params.id }, data: { isActive: false } }); return reply.code(204).send(); }
  catch { return reply.code(404).send(error("SERVICE_NOT_FOUND", "Layanan tidak ditemukan")); }
});

app.listen({ port, host: "0.0.0.0" }).catch((err) => { app.log.error(err); process.exit(1); });

