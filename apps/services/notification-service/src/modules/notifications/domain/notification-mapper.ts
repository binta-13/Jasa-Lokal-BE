import {
  userRegisteredEventSchema,
  orderCompletedEventSchema,
  orderCreatedEventSchema,
  providerProfileApprovedEventSchema,
  providerProfileRejectedEventSchema,
  reviewCreatedEventSchema,
} from "@jasakita/contracts";

export type NotificationDraft = {
  eventId: string;
  eventType: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
};

/**
 * Menerjemahkan event lintas service menjadi notifikasi in-app. Event yang
 * tidak memiliki penerima yang jelas (mis. event pembayaran tanpa customerId)
 * sengaja diabaikan; notification-service tidak boleh menebak penerima dengan
 * mengakses database service lain.
 */
export function mapEventToNotification(raw: unknown): NotificationDraft | null {
  const eventType = (raw as { eventType?: string } | null)?.eventType;
  if (!eventType) return null;

  switch (eventType) {
    case "identity.user-registered.v1": {
      const event = userRegisteredEventSchema.parse(raw);
      return {
        eventId: event.eventId,
        eventType: event.eventType,
        userId: event.data.userId,
        type: "ACCOUNT_CREATED",
        title: "Selamat datang di JasaKita",
        body: `Halo ${event.data.name}, akun Anda berhasil dibuat.`,
        data: { role: event.data.role },
      };
    }
    case "provider.profile-approved.v1": {
      const event = providerProfileApprovedEventSchema.parse(raw);
      return {
        eventId: event.eventId,
        eventType: event.eventType,
        userId: event.data.userId,
        type: "PROVIDER_APPROVED",
        title: "Profil provider disetujui",
        body: `Profil ${event.data.displayName} sudah terverifikasi.`,
        data: { providerId: event.data.providerId },
      };
    }
    case "provider.profile-rejected.v1": {
      const event = providerProfileRejectedEventSchema.parse(raw);
      return {
        eventId: event.eventId,
        eventType: event.eventType,
        userId: event.data.userId,
        type: "PROVIDER_REJECTED",
        title: "Profil provider ditolak",
        body: `Pengajuan profil ditolak: ${event.data.reason}`,
        data: { providerId: event.data.providerId },
      };
    }
    case "order.created.v1": {
      const event = orderCreatedEventSchema.parse(raw);
      return {
        eventId: event.eventId,
        eventType: event.eventType,
        userId: event.data.customerId,
        type: "ORDER_CREATED",
        title: "Order berhasil dibuat",
        body: `Order ${event.data.serviceTitle} menunggu pembayaran.`,
        data: { orderId: event.data.orderId, totalPrice: event.data.totalPrice },
      };
    }
    case "order.completed.v1": {
      const event = orderCompletedEventSchema.parse(raw);
      return {
        eventId: event.eventId,
        eventType: event.eventType,
        userId: event.data.customerId,
        type: "ORDER_COMPLETED",
        title: "Order selesai",
        body: "Pesanan Anda telah selesai. Berikan review untuk membantu pelanggan lain.",
        data: { orderId: event.data.orderId, providerId: event.data.providerId },
      };
    }
    case "review.created.v1": {
      const event = reviewCreatedEventSchema.parse(raw);
      return {
        eventId: event.eventId,
        eventType: event.eventType,
        userId: event.data.customerId,
        type: "REVIEW_SUBMITTED",
        title: "Review terkirim",
        body: "Terima kasih, review Anda sudah tersimpan.",
        data: { reviewId: event.data.reviewId, orderId: event.data.orderId },
      };
    }
    default:
      return null;
  }
}
