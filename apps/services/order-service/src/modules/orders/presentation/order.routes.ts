import type { FastifyInstance } from "fastify";
import type { OrderController } from "./order.controller";

export async function registerOrderRoutes(
  app: FastifyInstance,
  controller: OrderController,
  authGuard: (
    request: import("fastify").FastifyRequest,
    reply: import("fastify").FastifyReply,
  ) => Promise<unknown>,
) {
  app.post("/orders", { preHandler: authGuard }, controller.create);
  app.get("/orders", { preHandler: authGuard }, controller.list);
  app.get<{ Params: { id: string } }>("/orders/:id", { preHandler: authGuard }, controller.get);
  app.post<{ Params: { id: string } }>(
    "/orders/:id/transitions",
    { preHandler: authGuard },
    controller.transition,
  );
}
