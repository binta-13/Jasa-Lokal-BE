import { Prisma, PrismaClient } from "../../../generated/client";
import type {
  NotificationRepository,
  StoredNotification,
} from "../application/notification.repository";
import type { NotificationDraft } from "../domain/notification-mapper";

type NotificationRow = Awaited<ReturnType<PrismaClient["notification"]["findUniqueOrThrow"]>>;

function toStored(row: NotificationRow): StoredNotification {
  return {
    id: row.id,
    userId: row.userId,
    eventId: row.eventId,
    eventType: row.eventType,
    type: row.type,
    title: row.title,
    body: row.body,
    data: row.data as Record<string, unknown> | null,
    readAt: row.readAt,
    createdAt: row.createdAt,
  };
}

export class PrismaNotificationRepository implements NotificationRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(draft: NotificationDraft): Promise<"created" | "ignored"> {
    try {
      await this.prisma.notification.create({
        data: {
          userId: draft.userId,
          eventId: draft.eventId,
          eventType: draft.eventType,
          type: draft.type,
          title: draft.title,
          body: draft.body,
          data: draft.data === null ? Prisma.DbNull : (draft.data as Prisma.InputJsonValue),
        },
      });
      return "created";
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return "ignored";
      }
      throw error;
    }
  }

  async list(userId: string, input: { unreadOnly: boolean; page: number; pageSize: number }) {
    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(input.unreadOnly ? { readAt: null } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
      }),
      this.prisma.notification.count({ where }),
    ]);
    return { items: rows.map(toStored), total };
  }

  async markRead(id: string, userId: string): Promise<StoredNotification | null> {
    const updated = await this.prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });
    if (updated.count === 0) {
      const existing = await this.prisma.notification.findFirst({ where: { id, userId } });
      return existing ? toStored(existing) : null;
    }
    const row = await this.prisma.notification.findUnique({ where: { id } });
    return row ? toStored(row) : null;
  }

  async unreadCount(userId: string): Promise<number> {
    return this.prisma.notification.count({ where: { userId, readAt: null } });
  }
}
