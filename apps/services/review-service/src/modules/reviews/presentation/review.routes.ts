import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ReviewController } from "./review.controller";

export async function registerReviewRoutes(
  app: FastifyInstance,
  controller: ReviewController,
  authGuard: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>,
) {
  app.post("/reviews", { preHandler: authGuard }, controller.create);
  app.get<{ Params: { id: string } }>("/reviews/:id", controller.byId);
  app.get<{ Params: { orderId: string } }>(
    "/reviews/order/:orderId",
    { preHandler: authGuard },
    controller.byOrder,
  );
  app.get<{ Params: { providerId: string } }>(
    "/reviews/provider/:providerId",
    controller.byProvider,
  );
}
