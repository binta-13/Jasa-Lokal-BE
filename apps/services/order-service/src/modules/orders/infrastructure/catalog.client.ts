import { type CircuitBreaker, fetchJson, UpstreamError } from "@jasakita/service-kit";

export type CatalogService = {
  id: string;
  providerId: string;
  categoryId: string;
  title: string;
  description: string;
  priceType: "FIXED" | "HOURLY";
  price: string | number;
  isActive: boolean;
};

export class CatalogClient {
  constructor(
    private readonly baseUrl: string,
    private readonly breaker?: CircuitBreaker,
  ) {}

  async getService(serviceId: string, requestId?: string): Promise<CatalogService> {
    try {
      const response = await fetchJson<{ data: CatalogService }>(
        `${this.baseUrl}/services/${serviceId}`,
        { requestId, breaker: this.breaker },
      );
      return response.data;
    } catch (error) {
      if (error instanceof UpstreamError && error.status === 404) {
        throw new UpstreamError(404, "SERVICE_NOT_FOUND", "Layanan tidak ditemukan");
      }
      throw error;
    }
  }
}
