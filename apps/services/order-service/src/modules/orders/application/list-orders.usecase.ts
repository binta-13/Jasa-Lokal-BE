import type { AuthContext } from "@jasakita/service-kit";
import type { OrderRepository } from "./order.repository";
import type { ProviderClient } from "../infrastructure/provider.client";

export class ListOrdersUseCase {
  constructor(
    private readonly orders: OrderRepository,
    private readonly providers: ProviderClient,
  ) {}

  async execute(
    query: { as?: "customer" | "provider"; page: number; pageSize: number },
    context: AuthContext,
    requestId?: string,
  ) {
    const page = Math.max(1, query.page);
    const pageSize = Math.min(100, Math.max(1, query.pageSize));

    if (query.as === "provider") {
      const provider = await this.providers.getMine(context.authorization, requestId);
      if (!provider) return { items: [], total: 0, page, pageSize };
      const result = await this.orders.list({
        providerId: provider.id,
        page,
        pageSize,
      });
      return { ...result, items: result.items.map((order) => order.toSnapshot()), page, pageSize };
    }

    const result = await this.orders.list({
      customerId: context.userId,
      page,
      pageSize,
    });
    return { ...result, items: result.items.map((order) => order.toSnapshot()), page, pageSize };
  }
}
