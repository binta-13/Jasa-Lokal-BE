import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { uuidParamsGuard } from "@jasakita/service-kit";
import type { NotificationController } from "./notification.controller";
import type { NotificationRepository } from "../application/notification.repository";

export async function registerNotificationRoutes(
  app: FastifyInstance,
  controller: NotificationController,
  notifications: NotificationRepository,
  authGuard: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>,
) {
  app.get("/notifications", { preHandler: authGuard }, controller.list);
  app.get("/notifications/unread-count", { preHandler: authGuard }, async (request) => {
    const userId = (request as FastifyRequest & { user: { sub: string } }).user.sub;
    const count = await notifications.unreadCount(userId);
    return { data: { count }, error: null, meta: { requestId: request.id } };
  });
  app.patch<{ Params: { id: string } }>(
    "/notifications/:id/read",
    { preHandler: [uuidParamsGuard("id"), authGuard] },
    controller.markRead,
  );
}
