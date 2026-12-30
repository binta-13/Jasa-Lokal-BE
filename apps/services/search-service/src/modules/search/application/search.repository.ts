import type {
  CatalogServiceUpdatedEvent,
  ProviderProfileApprovedEvent,
  ProviderProfileRejectedEvent,
  ProviderProfileUpdatedEvent,
  ReviewCreatedEvent,
  SearchProviderResult,
  SearchServiceResult,
} from "@jasakita/contracts";

export type SearchServicesInput = {
  q?: string;
  categoryId?: string;
  providerId?: string;
  city?: string;
  minPrice?: number;
  maxPrice?: number;
  page: number;
  pageSize: number;
};

export type SearchProvidersInput = {
  q?: string;
  city?: string;
  page: number;
  pageSize: number;
};

export type PagedResult<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

export interface SearchRepository {
  indexService(event: CatalogServiceUpdatedEvent): Promise<"processed" | "ignored">;
  indexProvider(event: ProviderProfileApprovedEvent): Promise<"processed" | "ignored">;
  markProviderRejected(event: ProviderProfileRejectedEvent): Promise<"processed" | "ignored">;
  updateProviderProfile(event: ProviderProfileUpdatedEvent): Promise<"processed" | "ignored">;
  applyReview(event: ReviewCreatedEvent): Promise<"processed" | "ignored">;
  searchServices(
    input: SearchServicesInput,
  ): Promise<{ items: SearchServiceResult[]; total: number }>;
  searchProviders(
    input: SearchProvidersInput,
  ): Promise<{ items: SearchProviderResult[]; total: number }>;
}
