import "./tracing";
import { buildApp } from "./app";
import { env } from "./env";
import { shutdownTracing } from "@jasakita/observability";
import { registerOrderCompletedConsumer } from "./modules/reviews/infrastructure/order-completed.consumer";

async function main() {
  const { app, broker, outbox, registerOrderCompleted } = await buildApp();

  await app.listen({ port: env.PORT, host: "0.0.0.0" });
  outbox.start();

  broker
    .connectWithRetry()
    .then(async () => {
      await registerOrderCompletedConsumer(broker, registerOrderCompleted, app.log);
      app.log.info("Review order-completed consumer connected");
    })
    .catch((error) => {
      app.log.error({ err: error }, "RabbitMQ unavailable; outbox will retry publishing");
    });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "Shutting down review-service");
    outbox.stop();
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
