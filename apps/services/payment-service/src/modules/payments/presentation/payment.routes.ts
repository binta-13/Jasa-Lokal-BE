import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { uuidParamsGuard } from "@jasakita/service-kit";
import type { PaymentController } from "./payment.controller";

export async function registerPaymentRoutes(
  app: FastifyInstance,
  controller: PaymentController,
  authGuard: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>,
) {
  app.get<{ Params: { id: string } }>(
    "/payments/:id",
    { preHandler: [uuidParamsGuard("id"), authGuard] },
    controller.get,
  );
  app.get<{ Params: { orderId: string } }>(
    "/payments/order/:orderId",
    { preHandler: [uuidParamsGuard("orderId"), authGuard] },
    controller.getByOrder,
  );
  app.post("/webhooks/payment", controller.webhook);
}
