import "./tracing";
import { buildApp } from "./app";
import { env } from "./env";
import { shutdownTracing } from "@jasakita/observability";
import {
  registerPaymentResultConsumer,
  registerReviewConsumer,
} from "./modules/orders/infrastructure/order-event.consumer";

async function main() {
  const { app, broker, outbox, orders } = await buildApp();

  await app.listen({ port: env.PORT, host: "0.0.0.0" });
  outbox.start();

  broker
    .connectWithRetry()
    .then(async () => {
      await registerPaymentResultConsumer(broker, orders, app.log);
      await registerReviewConsumer(broker, orders, app.log);
      app.log.info("Order payment and review consumers connected");
    })
    .catch((error) => {
      app.log.error({ err: error }, "RabbitMQ unavailable; outbox will retry publishing");
    });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "Shutting down order-service");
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
