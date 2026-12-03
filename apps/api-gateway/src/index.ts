import Fastify from "fastify";
import { registerServiceProxy } from "./proxy";

const app = Fastify({ logger: true });
const port = Number(process.env.PORT || 4000);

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
