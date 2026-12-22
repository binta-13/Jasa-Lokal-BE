import type { FastifyReply, FastifyRequest } from "fastify";
import { notificationListQuerySchema } from "@jasakita/contracts";
import { getAuthContext } from "@jasakita/service-kit";
import {
  ListNotificationsUseCase,
  MarkNotificationReadUseCase,
} from "../application/notification.usecases";

export class NotificationController {
  constructor(
    private readonly listNotifications: ListNotificationsUseCase,
    private readonly markNotificationRead: MarkNotificationReadUseCase,
  ) {}

  list = async (request: FastifyRequest, reply: FastifyReply) => {
    const context = getAuthContext(request)!;
    const query = notificationListQuerySchema.parse(request.query);
    const result = await this.listNotifications.execute(context.userId, query);
    return reply.send({
      data: result.items,
      error: null,
      meta: {
        requestId: request.id,
        count: result.items.length,
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
      },
    });
  };

  markRead = async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const context = getAuthContext(request)!;
    const notification = await this.markNotificationRead.execute(request.params.id, context.userId);
    if (!notification) {
      return reply.code(404).send({
        data: null,
        error: { code: "NOT_FOUND", message: "Notifikasi tidak ditemukan" },
        meta: { requestId: request.id },
      });
    }
    return reply.send({ data: notification, error: null, meta: { requestId: request.id } });
  };
}
