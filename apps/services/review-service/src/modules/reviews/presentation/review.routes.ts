import type { FastifyInstance } from "fastify";
import { uuidParamsGuard } from "@jasakita/service-kit";
import type { ReviewController } from "./review.controller";

export async function registerReviewRoutes(
  app: FastifyInstance,
  controller: ReviewController,
  authGuard: (
    request: import("fastify").FastifyRequest,
    reply: import("fastify").FastifyReply,
  ) => Promise<unknown>,
) {
  app.post("/reviews", { preHandler: authGuard }, controller.create);
  app.get<{ Params: { id: string } }>(
    "/reviews/:id",
    { preHandler: uuidParamsGuard("id") },
    controller.byId,
  );
  app.get<{ Params: { orderId: string } }>(
    "/reviews/order/:orderId",
    { preHandler: [uuidParamsGuard("orderId"), authGuard] },
    controller.byOrder,
  );
  app.get<{ Params: { providerId: string } }>(
    "/reviews/provider/:providerId",
    { preHandler: uuidParamsGuard("providerId") },
    controller.byProvider,
  );
}
