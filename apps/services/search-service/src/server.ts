import "./tracing";
import { buildApp } from "./app";
import { env } from "./env";
import { shutdownTracing } from "@jasakita/observability";
import { registerSearchConsumers } from "./modules/search/infrastructure/search.consumers";

async function main() {
  const { app, broker, search } = await buildApp();

  await app.listen({ port: env.PORT, host: "0.0.0.0" });

  broker
    .connectWithRetry()
    .then(async () => {
      await registerSearchConsumers(broker, search, app.log);
      app.log.info("Search consumers connected");
    })
    .catch((error) => {
      app.log.error({ err: error }, "RabbitMQ unavailable; search read model will not update");
    });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "Shutting down search-service");
    await app.close();
    await shutdownTracing();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
