import type { NotificationRepository } from "../application/notification.repository";
import { toNotificationSnapshot } from "../application/notification.repository";
import type { NotificationDraft } from "../domain/notification-mapper";

export class ListNotificationsUseCase {
  constructor(private readonly notifications: NotificationRepository) {}

  async execute(userId: string, input: { unreadOnly: boolean; page: number; pageSize: number }) {
    const result = await this.notifications.list(userId, input);
    return {
      items: result.items.map(toNotificationSnapshot),
      total: result.total,
      page: input.page,
      pageSize: input.pageSize,
    };
  }
}

export class MarkNotificationReadUseCase {
  constructor(private readonly notifications: NotificationRepository) {}

  async execute(id: string, userId: string) {
    const row = await this.notifications.markRead(id, userId);
    return row ? toNotificationSnapshot(row) : null;
  }
}

export class CreateNotificationFromEventUseCase {
  constructor(private readonly notifications: NotificationRepository) {}

  async execute(draft: NotificationDraft) {
    return this.notifications.create(draft);
  }
}
