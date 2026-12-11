import { fetchJson, UpstreamError } from "@jasakita/service-kit";

export type ProviderProfile = {
  id: string;
  userId: string;
  displayName: string;
  verificationStatus: "PENDING" | "VERIFIED" | "REJECTED";
};

export class ProviderClient {
  constructor(private readonly baseUrl: string) {}

  async getMine(authorization: string, requestId?: string): Promise<ProviderProfile | null> {
    try {
      const response = await fetchJson<{ data: ProviderProfile }>(`${this.baseUrl}/me`, {
        headers: { authorization },
        requestId,
      });
      return response.data;
    } catch (error) {
      if (error instanceof UpstreamError && error.status === 404) return null;
      throw error;
    }
  }

  async getPublic(providerId: string, requestId?: string): Promise<ProviderProfile | null> {
    try {
      const response = await fetchJson<{ data: ProviderProfile }>(`${this.baseUrl}/${providerId}`, {
        requestId,
      });
      return response.data;
    } catch (error) {
      if (error instanceof UpstreamError && error.status === 404) return null;
      throw error;
    }
  }
}
