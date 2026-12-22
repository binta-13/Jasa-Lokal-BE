import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PaymentController } from "./payment.controller";

export async function registerPaymentRoutes(
  app: FastifyInstance,
  controller: PaymentController,
  authGuard: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>,
) {
  app.get<{ Params: { id: string } }>("/payments/:id", { preHandler: authGuard }, controller.get);
  app.get<{ Params: { orderId: string } }>(
    "/payments/order/:orderId",
    { preHandler: authGuard },
    controller.getByOrder,
  );
  app.post("/webhooks/payment", controller.webhook);
}
