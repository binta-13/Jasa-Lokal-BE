import type { NotificationSnapshot } from "@jasakita/contracts";
import type { NotificationDraft } from "../domain/notification-mapper";

export type StoredNotification = {
  id: string;
  userId: string;
  eventId: string;
  eventType: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  readAt: Date | null;
  createdAt: Date;
};

export function toNotificationSnapshot(row: StoredNotification): NotificationSnapshot {
  return {
    notificationId: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    data: row.data,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface NotificationRepository {
  create(draft: NotificationDraft): Promise<"created" | "ignored">;
  list(
    userId: string,
    input: { unreadOnly: boolean; page: number; pageSize: number },
  ): Promise<{ items: StoredNotification[]; total: number }>;
  markRead(id: string, userId: string): Promise<StoredNotification | null>;
  unreadCount(userId: string): Promise<number>;
}
