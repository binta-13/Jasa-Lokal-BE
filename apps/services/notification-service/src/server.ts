import "./tracing";
import { buildApp } from "./app";
import { env } from "./env";
import { shutdownTracing } from "@jasakita/observability";
import { registerNotificationConsumers } from "./modules/notifications/infrastructure/notification.consumer";

async function main() {
  const { app, broker, createNotification } = await buildApp();

  await app.listen({ port: env.PORT, host: "0.0.0.0" });

  broker
    .connectWithRetry()
    .then(async () => {
      await registerNotificationConsumers(broker, createNotification, app.log);
      app.log.info("Notification consumers connected");
    })
    .catch((error) => {
      app.log.error({ err: error }, "RabbitMQ unavailable; notifications will be retried");
    });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "Shutting down notification-service");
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
