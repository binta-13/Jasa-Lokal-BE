import Fastify from "fastify";

const app = Fastify({ logger: true });
const port = Number(process.env.PORT || 4102);
const service = "provider-service";
app.get("/health", async () => ({ data: { status: "ok", service }, error: null, meta: {} }));
app.get("/ready", async () => ({ data: { status: "ready", service }, error: null, meta: {} }));
app.listen({ port, host: "0.0.0.0" }).catch((error) => { app.log.error(error); process.exit(1); });
