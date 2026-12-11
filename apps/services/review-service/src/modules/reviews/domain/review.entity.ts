import { randomUUID } from "node:crypto";
import type { ReviewSnapshot } from "@jasakita/contracts";

export type ReviewProps = {
  id: string;
  orderId: string;
  customerId: string;
  providerId: string;
  rating: number;
  comment: string | null;
  createdAt: Date;
};

export type CreateReviewProps = {
  orderId: string;
  customerId: string;
  providerId: string;
  rating: number;
  comment?: string | null;
};

export class InvalidRatingError extends Error {
  constructor() {
    super("Rating harus berupa bilangan bulat antara 1 dan 5");
    this.name = "InvalidRatingError";
  }
}

export class Review {
  private constructor(private readonly props: ReviewProps) {}

  static create(input: CreateReviewProps): Review {
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
      throw new InvalidRatingError();
    }

    const comment = input.comment?.trim() || null;
    if (comment && comment.length > 2000) {
      throw new Error("Komentar maksimal 2000 karakter");
    }

    return new Review({
      id: randomUUID(),
      orderId: input.orderId,
      customerId: input.customerId,
      providerId: input.providerId,
      rating: input.rating,
      comment,
      createdAt: new Date(),
    });
  }

  static fromPersistence(props: ReviewProps): Review {
    return new Review({ ...props });
  }

  get id() {
    return this.props.id;
  }
  get orderId() {
    return this.props.orderId;
  }
  get customerId() {
    return this.props.customerId;
  }
  get providerId() {
    return this.props.providerId;
  }
  get rating() {
    return this.props.rating;
  }
  get comment() {
    return this.props.comment;
  }
  get createdAt() {
    return this.props.createdAt;
  }

  toSnapshot(): ReviewSnapshot {
    return {
      reviewId: this.props.id,
      orderId: this.props.orderId,
      providerId: this.props.providerId,
      customerId: this.props.customerId,
      rating: this.props.rating,
      comment: this.props.comment,
      createdAt: this.props.createdAt.toISOString(),
    };
  }
}
