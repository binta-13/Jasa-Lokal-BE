import type { FastifyInstance } from "fastify";
import { uuidParamsGuard } from "@jasakita/service-kit";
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
  app.get<{ Params: { id: string } }>(
    "/orders/:id",
    { preHandler: [uuidParamsGuard("id"), authGuard] },
    controller.get,
  );
  app.post<{ Params: { id: string } }>(
    "/orders/:id/transitions",
    { preHandler: [uuidParamsGuard("id"), authGuard] },
    controller.transition,
  );
}
