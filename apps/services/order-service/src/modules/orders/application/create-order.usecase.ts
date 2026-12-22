import type { AuthContext } from "@jasakita/service-kit";
import { createEventEnvelope } from "@jasakita/service-kit";
import { UpstreamError } from "@jasakita/service-kit";
import { Order } from "../domain/order.entity";
import type { OrderRepository, OutboxEventInput } from "./order.repository";
import type { CatalogClient } from "../infrastructure/catalog.client";
import type { ProviderClient } from "../infrastructure/provider.client";

export type CreateOrderCommand = {
  providerId: string;
  serviceId: string;
  scheduledAt: string;
  address: string;
  notes?: string;
};

export class CreateOrderUseCase {
  constructor(
    private readonly orders: OrderRepository,
    private readonly catalog: CatalogClient,
    private readonly providers: ProviderClient,
  ) {}

  async execute(command: CreateOrderCommand, context: AuthContext, requestId?: string) {
    if (context.role !== "USER" && context.role !== "ADMIN") {
      throw new UpstreamError(403, "FORBIDDEN", "Hanya customer yang dapat membuat order");
    }

    const service = await this.catalog.getService(command.serviceId, requestId);
    if (!service.isActive) {
      throw new UpstreamError(409, "SERVICE_INACTIVE", "Layanan sedang tidak aktif");
    }
    if (service.providerId !== command.providerId) {
      throw new UpstreamError(400, "PROVIDER_MISMATCH", "Provider tidak sesuai dengan layanan");
    }

    const provider = await this.providers.getPublic(command.providerId, requestId);
    if (!provider || provider.verificationStatus !== "VERIFIED") {
      throw new UpstreamError(409, "PROVIDER_NOT_VERIFIED", "Provider belum terverifikasi");
    }

    const scheduledAt = new Date(command.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now()) {
      throw new UpstreamError(400, "INVALID_SCHEDULE", "Jadwal order harus di masa depan");
    }

    const totalPrice = Math.round(Number(service.price));
    if (!Number.isFinite(totalPrice) || totalPrice <= 0) {
      throw new UpstreamError(422, "INVALID_PRICE", "Harga layanan tidak valid");
    }

    const order = Order.create({
      customerId: context.userId,
      providerId: command.providerId,
      serviceId: command.serviceId,
      scheduledAt,
      address: command.address.trim(),
      notes: command.notes?.trim() || null,
      serviceTitleSnapshot: service.title,
      providerNameSnapshot: provider.displayName,
      totalPrice,
      currency: "IDR",
    });

    const event = createEventEnvelope({
      eventType: "order.created.v1",
      producer: "order-service",
      correlationId: requestId,
      data: {
        orderId: order.id,
        customerId: order.customerId,
        providerId: order.providerId,
        serviceId: order.serviceId,
        serviceTitle: order.serviceTitleSnapshot,
        totalPrice: order.totalPrice,
        currency: order.currency,
        scheduledAt: order.scheduledAt.toISOString(),
        address: order.address,
        createdAt: order.createdAt.toISOString(),
      },
    });

    const outbox: OutboxEventInput[] = [{ eventType: event.eventType, payload: event }];

    await this.orders.create(
      order,
      { actorId: context.userId, action: "CREATE", toValue: order.status },
      outbox,
    );

    return order.toSnapshot();
  }
}
