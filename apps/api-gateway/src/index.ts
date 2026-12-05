import Fastify from "fastify";
import cors from "@fastify/cors";
import { registerServiceProxy } from "./proxy";

const app = Fastify({ logger: true });
const port = Number(process.env.PORT || 4000);

// Daftar origin frontend yang diizinkan, dipisah koma. Wajib eksplisit karena credentials: true
// tidak boleh dipakai bersama origin wildcard.
const allowedOrigins = (process.env.CORS_ORIGIN || "http://localhost:3000").split(",").map((origin) => origin.trim()).filter(Boolean);

app.register(cors, {
  origin: allowedOrigins,
  credentials: true,
  methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
  exposedHeaders: ["X-Request-Id"],
  maxAge: 600,
});

// Proteksi CSRF dasar untuk auth berbasis cookie: request yang mengubah data dari browser
// harus berasal dari origin yang diizinkan. Request tanpa header Origin (curl, server-side) dilewatkan.
app.addHook("onRequest", async (request, reply) => {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
  const origin = request.headers.origin;
  if (origin && !allowedOrigins.includes(origin)) {
    return reply.code(403).send({ data: null, error: { code: "ORIGIN_NOT_ALLOWED", message: "Origin tidak diizinkan" }, meta: { requestId: request.id } });
  }
});

const services = [
  ["auth", process.env.AUTH_SERVICE_URL || "http://localhost:4101"],
  ["provider", process.env.PROVIDER_SERVICE_URL || "http://localhost:4102"],
  ["catalog", process.env.CATALOG_SERVICE_URL || "http://localhost:4103"],
  ["order", process.env.ORDER_SERVICE_URL || "http://localhost:4104"],
  ["payment", process.env.PAYMENT_SERVICE_URL || "http://localhost:4105"],
] as const;

for (const [prefix, upstream] of services) registerServiceProxy(app, { prefix, upstream });

app.get("/health", async () => ({ data: { status: "ok", service: "api-gateway" }, error: null, meta: {} }));
app.get("/ready", async () => ({ data: { status: "ready", service: "api-gateway" }, error: null, meta: {} }));

app.listen({ port, host: "0.0.0.0" }).catch((error) => { app.log.error(error); process.exit(1); });
