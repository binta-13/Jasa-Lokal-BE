import type { AuthContext } from "@jasakita/service-kit";
import { OrderNotFoundError, OrderForbiddenError } from "../domain/order.errors";
import type { OrderRepository } from "./order.repository";
import type { ProviderClient } from "../infrastructure/provider.client";

export class GetOrderUseCase {
  constructor(
    private readonly orders: OrderRepository,
    private readonly providers: ProviderClient,
  ) {}

  async execute(orderId: string, context: AuthContext, requestId?: string) {
    const order = await this.orders.findById(orderId);
    if (!order) throw new OrderNotFoundError(orderId);

    if (context.role === "ADMIN" || order.customerId === context.userId) {
      return order.toSnapshot();
    }

    const provider = await this.providers.getMine(context.authorization, requestId);
    if (provider && provider.id === order.providerId) {
      return order.toSnapshot();
    }

    throw new OrderForbiddenError();
  }
}
