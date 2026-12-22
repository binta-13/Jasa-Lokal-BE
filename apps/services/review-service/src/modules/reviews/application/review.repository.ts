import type { Review } from "../domain/review.entity";

export type OutboxEventInput = {
  eventType: string;
  payload: Record<string, unknown>;
};

export type EligibilityInput = {
  eventId: string;
  eventType: string;
  orderId: string;
  customerId: string;
  providerId: string;
  completedAt: Date;
};

export type ReviewEligibility = {
  orderId: string;
  customerId: string;
  providerId: string;
};

export interface ReviewRepository {
  registerEligibility(input: EligibilityInput): Promise<"processed" | "ignored">;
  findEligibility(orderId: string): Promise<ReviewEligibility | null>;
  create(review: Review, outbox: OutboxEventInput[]): Promise<void>;
  findById(id: string): Promise<Review | null>;
  findByOrderId(orderId: string): Promise<Review | null>;
  listByProvider(
    providerId: string,
    page: number,
    pageSize: number,
  ): Promise<{ items: Review[]; total: number }>;
}
